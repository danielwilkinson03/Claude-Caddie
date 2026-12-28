import type { LatLon } from '../types';

const EARTH_RADIUS_M = 6_371_008.8;
const YARDS_PER_METRE = 1 / 0.9144;

/** Straight-line ground distance. Off by at most about 0.5%, or 1 yard in 200, against a survey-grade model. */
export function distanceYards(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h))) * YARDS_PER_METRE;
}
