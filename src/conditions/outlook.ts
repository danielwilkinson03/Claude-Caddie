// The rain and sunset outlook shown before a round. Sunset is worked out on the phone, so it needs no signal.
// Rain comes from Open-Meteo and is only ever a chance. Nothing here is saved.

import type { LatLon } from '../types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** An ordinary pace for a group. The screen always says it is what the hole count is based on. */
export const MINUTES_PER_HOLE = 15;
/** How far ahead to look for rain: 18 holes at that pace, which `rainLine` puts in words. */
export const ROUND_MS = 18 * MINUTES_PER_HOLE * MINUTE;
const POSSIBLE = 30;
const LIKELY = 60;
/** Courses this close together share one forecast. */
const SAME_AREA_KM = 25;

const DEG = Math.PI / 180;
const J2000_MS = Date.UTC(2000, 0, 1, 12);

/** Sunrise and sunset for the day nearest to `now` at that place. Null where the sun doesn't rise or set that day. */
export function sunTimes(at: LatLon, now: number): { rise: number; set: number } | null {
  const west = -at.lon / 360;
  const day = Math.round((now - J2000_MS) / DAY - 0.0009 - west);
  const noon = day + 0.0009 + west;
  const anomaly = (357.5291 + 0.98560028 * noon) * DEG;
  const centre = 1.9148 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly) + 0.0003 * Math.sin(3 * anomaly);
  const longitude = anomaly + (centre + 180 + 102.9372) * DEG;
  const highest = noon + 0.0053 * Math.sin(anomaly) - 0.0069 * Math.sin(2 * longitude);
  const tilt = Math.asin(Math.sin(longitude) * Math.sin(23.4397 * DEG));
  const lat = at.lat * DEG;
  const cos = (Math.sin(-0.833 * DEG) - Math.sin(lat) * Math.sin(tilt)) / (Math.cos(lat) * Math.cos(tilt));
  if (!(Math.abs(cos) <= 1)) return null;
  const half = Math.acos(cos) / DEG / 360;
  return { rise: J2000_MS + (highest - half) * DAY, set: J2000_MS + (highest + half) * DAY };
}

export interface RainHour {
  from: number;
  to: number;
  /** Percent. */
  chance: number;
}

export interface Forecast {
  /** When the phone got it. */
  at: number;
  hours: RainHour[];
}

/** Hours with no number are left out, so a gap is never read as "dry". */
export function readForecast(json: unknown, at: number): Forecast | null {
  const hourly = (json as { hourly?: Record<string, unknown> } | null)?.hourly;
  const [times, chances] = [hourly?.time, hourly?.precipitation_probability];
  if (!Array.isArray(times) || !Array.isArray(chances)) return null;
  // Each number is the chance of rain in the hour before its time.
  const hours = times.flatMap((time: unknown, i): RainHour[] => {
    const chance: unknown = chances[i];
    if (typeof time !== 'number' || typeof chance !== 'number' || !Number.isFinite(time) || !Number.isFinite(chance)) return [];
    return [{ from: time * 1000 - HOUR, to: time * 1000, chance }];
  });
  return hours.length ? { at, hours } : null;
}

export interface Line {
  text: string;
  detail: string;
  /** Worth stopping to read. */
  warn: boolean;
}

/** "2 PM" or "5:37 PM", in the phone's time zone. */
export function clock(ms: number): string {
  const minute = Math.round(ms / MINUTE) * MINUTE;
  const onTheHour = new Date(minute).getMinutes() === 0;
  return new Date(minute).toLocaleTimeString('en-US', { hour: 'numeric', ...(!onTheHour && { minute: '2-digit' }) }).replace(/\s/g, ' ');
}

/** Rain over the length of a round. Null when the forecast doesn't cover all of it. */
export function rainLine(forecast: Forecast, now: number): Line | null {
  const end = now + ROUND_MS;
  const ahead = forecast.hours.filter((h) => h.to > now && h.from < end).sort((a, b) => a.from - b.from);
  let covered = now;
  for (const h of ahead) if (h.from <= covered) covered = Math.max(covered, h.to);
  if (covered < end) return null;
  const highest = Math.round(Math.max(...ahead.map((h) => h.chance)));
  const detail = `${highest ? `Up to ${highest}%` : '0%'} chance in the next 4½ hours`;
  const when = (h: RainHour) => (h.from <= now ? 'now' : `from ${clock(h.from)}`);
  const possible = ahead.find((h) => h.chance >= POSSIBLE);
  const likely = ahead.find((h) => h.chance >= LIKELY);
  if (!possible) return { text: 'Rain unlikely', detail, warn: false };
  if (!likely) return { text: `Rain possible ${when(possible)}`, detail, warn: true };
  const before = possible === likely ? '' : `possible ${when(possible)}, `;
  return { text: `Rain ${before}likely ${when(likely)}`, detail, warn: true };
}

/** Whether a round started now would finish before sunset. Null where the sun doesn't set today. */
export function sunsetLine(at: LatLon, now: number): Line | null {
  const sun = sunTimes(at, now);
  if (!sun) return null;
  if (now >= sun.set) return { text: `The sun set at ${clock(sun.set)}`, detail: 'No daylight left today', warn: true };
  const holes = Math.floor((sun.set - Math.max(now, sun.rise)) / (MINUTES_PER_HOLE * MINUTE));
  const pace = `at ${MINUTES_PER_HOLE} minutes a hole`;
  return {
    text: `Sunset ${clock(sun.set)}`,
    detail:
      holes >= 18 ? `Time for 18 holes ${pace}` : holes >= 1 ? `Time for about ${holes} ${holes === 1 ? 'hole' : 'holes'} ${pace}` : 'Not enough daylight for a hole',
    warn: holes < 18,
  };
}

export interface Place {
  name: string;
  at: LatLon;
  /** When he last played or downloaded it. */
  used: number;
}

const kmApart = (a: LatLon, b: LatLon) =>
  Math.hypot(a.lat - b.lat, (((((a.lon - b.lon + 180) % 360) + 360) % 360) - 180) * Math.cos(a.lat * DEG)) * 111.32;

/** The most recently used course in each area, latest first. */
export function areas(places: Place[], most: number): Place[] {
  const kept: Place[] = [];
  for (const place of [...places].sort((a, b) => b.used - a.used))
    if (kept.length < most && kept.every((k) => kmApart(k.at, place.at) > SAME_AREA_KM)) kept.push(place);
  return kept;
}
