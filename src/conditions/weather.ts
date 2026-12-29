// Live weather from Open-Meteo: free, no key. It is sent a position rounded to about a kilometre and nothing else.

import { useEffect, useRef } from 'react';
import { store } from '../storage/store';
import type { LatLon, Round, Weather } from '../types';

/** The service has new numbers every 15 minutes. */
const REFRESH_MS = 15 * 60_000;
const RETRY_MS = 3 * 60_000;
const CHECK_MS = 20_000;
export const TIMEOUT_MS = 12_000;

/** Every request goes through here, so none can send an exact position. */
export function weatherAddress(at: LatLon, ask: Record<string, string>): string {
  const params = new URLSearchParams({ latitude: at.lat.toFixed(2), longitude: at.lon.toFixed(2), timeformat: 'unixtime', ...ask });
  return `https://api.open-meteo.com/v1/forecast?${params}`;
}

export const weatherUrl = (at: LatLon) =>
  weatherAddress(at, {
    current: 'temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
  });

/** Null when anything needed is missing, so a gap is never read as "no wind". */
export function readWeather(json: unknown): Weather | null {
  const c = (json as { current?: Record<string, unknown> } | null)?.current;
  const number = (key: string) => {
    const v = c?.[key];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  const time = number('time');
  const tempF = number('temperature_2m');
  const windMph = number('wind_speed_10m');
  const windFromDeg = number('wind_direction_10m');
  if (time === null || tempF === null || windMph === null || windFromDeg === null) return null;
  return { at: time * 1000, tempF, windMph, gustMph: number('wind_gusts_10m'), windFromDeg };
}

export function isDue(weather: { at: number } | null | undefined, lastTry: number, now: number): boolean {
  return now - (weather?.at ?? 0) >= REFRESH_MS && now - lastTry >= RETRY_MS;
}

/** Keeps the round's weather fresh while its screen is open. A failure changes nothing: the old reading keeps its age. */
export function useWeatherUpdates(round: Round, at: LatLon | null) {
  const place = useRef(at);
  place.current = at;
  const id = round.id;
  const known = at !== null;
  useEffect(() => {
    let lastTry = 0;
    const check = async () => {
      const where = place.current;
      if (!where || !navigator.onLine || document.hidden) return;
      const now = Date.now();
      if (!isDue(store.get('rounds', id)?.weather, lastTry, now)) return;
      lastTry = now;
      try {
        const reply = await fetch(weatherUrl(where), { signal: AbortSignal.timeout(TIMEOUT_MS) });
        const weather = reply.ok ? readWeather(await reply.json()) : null;
        // Read again: shots may have been saved while waiting.
        const latest = store.get('rounds', id);
        if (weather && latest && latest.finishedAt === null) void store.put('rounds', id, { ...latest, weather });
      } catch {
        // No signal. Tried again shortly.
      }
    };
    const back = () => {
      lastTry = 0;
      void check();
    };
    const look = () => void check();
    look();
    const timer = setInterval(look, CHECK_MS);
    window.addEventListener('online', back);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', back);
      document.removeEventListener('visibilitychange', look);
    };
  }, [id, known]);
}
