// The plays-like estimate. These are widely used rules of thumb, not physics and not Daniel's own shots, so the
// result is never shown without the words "plays like".

import type { Weather } from '../types';

/** Extra distance per mph of wind in the face, and less per mph of wind behind. */
const INTO_PER_MPH = 0.01;
const HELPING_PER_MPH = 0.005;
/** About 2 yards for every 10 degrees on a 250 yard drive, compared with a mild day. */
const PER_DEGREE_F = 0.0008;
const MILD_F = 70;

/** Nearer than this he is chipping. Further than this he can't reach the green, so its plays-like number means nothing. */
const MIN_YARDS = 40;
const MAX_YARDS = 280;
/** The rules of thumb stop working in a wind this strong. */
const MAX_WIND_MPH = 30;
/** Weather older than this says too little about now. */
export const WEATHER_LASTS_MS = 60 * 60_000;

export interface PlaysLike {
  /** An estimate, never a measured distance. */
  yards: number;
  /** The measured distance it was worked out from. */
  measured: number;
  /** False when there is no recent weather, so wind and temperature were left out. */
  windCounted: boolean;
  /** How far the green is above him, negative when below. Null when the heights aren't known, so hills were left out. */
  riseYards: number | null;
}

/** True when the wind matters too much to ignore but can't be estimated, so no club should be suggested either. */
export const tooWindy = (weather: Weather | null) => weather !== null && weather.windMph > MAX_WIND_MPH;

/** Weather recent enough to use, or null. */
export function recentWeather(weather: Weather | null | undefined, now: number): Weather | null {
  return weather && now - weather.at <= WEATHER_LASTS_MS ? weather : null;
}

export const ageMinutes = (weather: Weather, now: number) => Math.max(0, Math.round((now - weather.at) / 60_000));

/** Direction the wind comes from compared with the shot: 0 is straight in his face, 90 is from his right, -90 from his left. */
export function windAngle(windFromDeg: number, shotBearing: number): number {
  return ((((windFromDeg - shotBearing + 180) % 360) + 360) % 360) - 180;
}

export function describeWind(angle: number): string {
  const side = angle > 0 ? 'right' : 'left';
  const off = Math.abs(angle);
  if (off <= 22.5) return 'into you';
  if (off < 67.5) return `into you from the ${side}`;
  if (off <= 112.5) return `across from the ${side}`;
  if (off < 157.5) return `helping from the ${side}`;
  return 'helping';
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compass = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;

/** `weather` must be recent. Null when the shot or the wind is outside what the rules cover, or when nothing is known. */
export function estimate(measured: number, shotBearing: number, weather: Weather | null, riseYards: number | null): PlaysLike | null {
  if (measured < MIN_YARDS || measured > MAX_YARDS || (!weather && riseYards === null)) return null;
  let yards = measured;
  if (weather) {
    if (tooWindy(weather)) return null;
    const into = weather.windMph * Math.cos((windAngle(weather.windFromDeg, shotBearing) * Math.PI) / 180);
    yards *= 1 + into * (into > 0 ? INTO_PER_MPH : HELPING_PER_MPH);
    yards *= 1 + (MILD_F - weather.tempF) * PER_DEGREE_F;
  }
  yards += riseYards ?? 0;
  return { yards: Math.round(yards), measured, windCounted: weather !== null, riseYards };
}
