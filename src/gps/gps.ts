import { Capacitor } from '@capacitor/core';
import { Geolocation, type Position } from '@capacitor/geolocation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { GpsFix } from '../types';

/** Worse than this and a distance could be a club or more out, so the app won't show it as measured. */
export const GOOD_ACCURACY_M = 10;
/** Older than this and the golfer may have moved on. */
export const FRESH_MS = 5_000;
/** How long after a tap a reading still counts as "where he was". Short, because he hits and walks off. */
export const WAIT_MS = 8_000;

export type GpsStatus = 'off' | 'searching' | 'ok' | 'weak' | 'approximate' | 'denied' | 'unavailable';

export interface GpsState {
  status: GpsStatus;
  /** Latest reading, including a weak one (check `accuracyM`). Null when there is none from the last few seconds. */
  fix: GpsFix | null;
}

type Problem = 'denied' | 'unavailable';

let fix: GpsFix | null = null;
let problem: Problem | null = null;
/** Android was told to share only a rough area, so no reading will ever be good enough. */
let approximate = false;
let users = 0;
let watch: Promise<string | null> | null = null;
/** Moving between two screens that use GPS ends one watch and begins another. They must not overlap. */
let ended: Promise<void> = Promise.resolve();
let browserPoll: ReturnType<typeof setInterval> | undefined;
let restart: ReturnType<typeof setTimeout> | undefined;
let version = 0;
const listeners = new Set<() => void>();

function notify() {
  version++;
  listeners.forEach((l) => l());
}

export function isAccurate(f: GpsFix | null): f is GpsFix {
  return f !== null && !f.tapped && f.accuracyM <= GOOD_ACCURACY_M;
}

export function describe(
  running: boolean,
  latest: GpsFix | null,
  trouble: Problem | null,
  now: number,
  roughOnly = false,
): GpsState {
  if (!running) return { status: 'off', fix: null };
  if (trouble === 'denied') return { status: 'denied', fix: null };
  const fresh = latest && now - latest.at <= FRESH_MS ? latest : null;
  if (isAccurate(fresh)) return { status: 'ok', fix: fresh };
  if (roughOnly) return { status: 'approximate', fix: fresh };
  if (fresh) return { status: 'weak', fix: fresh };
  return { status: trouble ?? 'searching', fix: null };
}

/** GPS right now. Use this in tap handlers, because what a screen last drew may be out of date. */
export const currentGps = (): GpsState => describe(users > 0, fix, problem, Date.now(), approximate);

function accept({ coords, timestamp }: Position) {
  if (!users) return;
  fix = { lat: coords.latitude, lon: coords.longitude, accuracyM: coords.accuracy, at: timestamp };
  problem = null;
}

function fail(error: unknown) {
  problem = isLocationOff(error) ? 'denied' : 'unavailable';
  // The phone ends a watch when it reports an error, so begin another. If location is off, wait to be asked.
  if (problem === 'unavailable') {
    clearTimeout(restart);
    restart = setTimeout(retryGps, 5000);
  }
  notify();
}

/** Refused for this app, or switched off for the whole phone. */
function isLocationOff(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: string };
  return code === 1 || /^OS-PLUG-GLOC-00(03|07|09|17)$/.test(String(code)) || /denied/i.test(message ?? '');
}

async function start(): Promise<string | null> {
  problem = null;
  try {
    const id = await Geolocation.watchPosition(
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0, interval: 1000, minimumUpdateInterval: 1000 },
      (position, error) => {
        if (position) {
          accept(position);
          notify();
          if (!isAccurate(fix)) void checkPrecise();
        } else if (error) fail(error);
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
    fail(error);
    return null;
  }
}

async function checkPrecise() {
  try {
    const { location, coarseLocation } = await Geolocation.checkPermissions();
    const rough = location !== 'granted' && coarseLocation === 'granted';
    if (rough !== approximate) {
      approximate = rough;
      notify();
    }
  } catch {
    // Not every browser can say. The accuracy limit still applies.
  }
}

async function stop(running: Promise<string | null>) {
  const id = await running;
  clearInterval(browserPoll);
  if (id) await Geolocation.clearWatch({ id });
}

/** Starts again after a refusal or failure, asking for permission if Android allows. */
export async function retryGps() {
  clearTimeout(restart);
  if (approximate) {
    await Geolocation.requestPermissions({ permissions: ['location'] }).catch(() => undefined);
    await checkPrecise();
  }
  if (!users) return;
  const old = watch;
  watch = (async () => {
    if (old) await stop(old);
    return start();
  })();
  notify();
}

/** Keeps GPS on until the returned function is called. Everyone shares one watcher. */
function hold(): () => void {
  if (users++ === 0) watch = ended.then(start);
  return () => {
    if (--users > 0) return;
    if (watch) ended = stop(watch).catch(() => undefined);
    watch = null;
    fix = null;
    clearTimeout(restart);
  };
}

/** Turns GPS on while the calling screen is showing. */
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
    const release = hold();
    // Readings go stale without an event, so look again every couple of seconds.
    const timer = setInterval(() => tick((n) => n + 1), 2000);
    return () => {
      clearInterval(timer);
      release();
    };
  }, []);
  return currentGps();
}

/**
 * The next accurate reading taken within `WAIT_MS` of now, or else the best weak one, or null. Readings are judged by
 * the time they were taken, because Android pauses timers while the phone is in a pocket.
 */
export function waitForFix(): Promise<GpsFix | null> {
  const deadline = Date.now() + WAIT_MS;
  const release = hold();
  let best: GpsFix | null = null;
  return new Promise((resolve) => {
    const done = () => {
      listeners.delete(check);
      clearTimeout(timer);
      release();
      resolve(best);
    };
    const check = () => {
      const latest = currentGps().fix;
      if (latest && latest.at <= deadline && (!best || latest.accuracyM < best.accuracyM)) best = latest;
      if (isAccurate(best) || Date.now() > deadline) done();
    };
    const timer = setTimeout(done, WAIT_MS);
    listeners.add(check);
    check();
  });
}
