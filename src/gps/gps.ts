import { Capacitor } from '@capacitor/core';
import { Geolocation, type Position } from '@capacitor/geolocation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { GpsFix } from '../types';

/** Worse than this and a distance could be a club or more out, so the app won't show it as measured. */
export const GOOD_ACCURACY_M = 10;
/** Older than this and the golfer may have moved on. */
export const FRESH_MS = 5_000;

export type GpsStatus = 'off' | 'searching' | 'ok' | 'weak' | 'denied' | 'unavailable';

export interface GpsState {
  status: GpsStatus;
  /** Latest reading, including a weak one (check `accuracyM`). Null when there is none from the last few seconds. */
  fix: GpsFix | null;
}

let fix: GpsFix | null = null;
let problem: 'denied' | 'unavailable' | null = null;
let users = 0;
let watch: Promise<string | null> | null = null;
let browserPoll: ReturnType<typeof setInterval> | undefined;
let restart: ReturnType<typeof setTimeout> | undefined;
let version = 0;
const listeners = new Set<() => void>();

function notify() {
  version++;
  listeners.forEach((l) => l());
}

export function isAccurate(f: GpsFix | null): f is GpsFix {
  return f !== null && f.accuracyM <= GOOD_ACCURACY_M;
}

export function describe(
  running: boolean,
  latest: GpsFix | null,
  trouble: 'denied' | 'unavailable' | null,
  now: number,
): GpsState {
  if (!running) return { status: 'off', fix: null };
  if (trouble === 'denied') return { status: 'denied', fix: null };
  if (!latest || now - latest.at > FRESH_MS) return { status: trouble ?? 'searching', fix: null };
  return { status: isAccurate(latest) ? 'ok' : 'weak', fix: latest };
}

export const currentGps = (): GpsState => describe(users > 0, fix, problem, Date.now());

function accept({ coords, timestamp }: Position) {
  if (!users) return;
  fix = { lat: coords.latitude, lon: coords.longitude, accuracyM: coords.accuracy, at: timestamp };
  problem = null;
}

function restartSoon() {
  clearTimeout(restart);
  restart = setTimeout(retryGps, 5000);
}

async function start(): Promise<string | null> {
  problem = null;
  try {
    const id = await Geolocation.watchPosition(
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0, interval: 1000, minimumUpdateInterval: 1000 },
      (position, error) => {
        if (position) accept(position);
        else if (error) {
          problem = isDenied(error) ? 'denied' : 'unavailable';
          // The phone ends a watch when it reports an error, so begin another. If location is off, wait to be asked.
          if (problem === 'unavailable') restartSoon();
        }
        notify();
      },
    );
    // The phone reports every second even when standing still. A browser reports only movement, so ask it.
    if (!Capacitor.isNativePlatform())
      browserPoll = setInterval(() => {
        Geolocation.getCurrentPosition({ enableHighAccuracy: true, maximumAge: 0 }).then(
          (position) => {
            accept(position);
            notify();
          },
          () => undefined,
        );
      }, 1000);
    return id;
  } catch (error) {
    problem = isDenied(error) ? 'denied' : 'unavailable';
    if (problem === 'unavailable') restartSoon();
    notify();
    return null;
  }
}

function isDenied(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: string };
  return code === 1 || code === 'OS-PLUG-GLOC-0003' || code === 'OS-PLUG-GLOC-0007' || /denied/i.test(message ?? '');
}

async function stop(running: Promise<string | null>) {
  const id = await running;
  clearInterval(browserPoll);
  if (id) await Geolocation.clearWatch({ id });
}

/** Starts again after a refusal or failure, asking for permission if Android allows. */
export function retryGps() {
  if (!users) return;
  clearTimeout(restart);
  if (watch) void stop(watch);
  watch = start();
  notify();
}

/** Turns GPS on while the calling screen is showing. All callers share one watcher. */
export function useGps(): GpsState {
  const [, tick] = useState(0);
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
  useEffect(() => {
    if (users++ === 0) watch = start();
    // Readings go stale without an event, so look again every couple of seconds.
    const timer = setInterval(() => tick((n) => n + 1), 2000);
    return () => {
      clearInterval(timer);
      if (--users === 0 && watch) {
        void stop(watch);
        watch = null;
        fix = null;
        clearTimeout(restart);
      }
    };
  }, []);
  return currentGps();
}

/**
 * The next fresh, accurate reading, or the best weak one after `waitMs`, or null. The wait is short because the
 * golfer hits and walks off, and a later reading would be from somewhere else.
 */
export function waitForFix(waitMs = 8_000): Promise<GpsFix | null> {
  return new Promise((resolve) => {
    const done = (result: GpsFix | null) => {
      listeners.delete(check);
      clearTimeout(timer);
      resolve(result);
    };
    const check = () => {
      const now = currentGps();
      if (now.status === 'ok') done(now.fix);
    };
    const timer = setTimeout(() => done(currentGps().fix), waitMs);
    listeners.add(check);
    check();
  });
}
