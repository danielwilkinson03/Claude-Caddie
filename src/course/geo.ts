// Distance maths. Every distance the app shows comes from here, never from Claude.
// Kept free of React and storage so it can be tested on its own.

import type { LatLon } from '../types';

export type { LatLon };

/** A point in metres east (x) and north (y) of some nearby origin. */
export interface XY {
  x: number;
  y: number;
}

export const YARDS_PER_METRE = 1 / 0.9144;

const RAD = Math.PI / 180;
const WGS84_A = 6378137;
const WGS84_E2 = 0.00669437999014;

/** Metres covered by one degree of latitude and longitude at this latitude, on the GPS (WGS84) earth shape. */
function metresPerDegree(lat: number) {
  const s = Math.sin(lat * RAD);
  const w = 1 - WGS84_E2 * s * s;
  return {
    lat: ((WGS84_A * (1 - WGS84_E2)) / Math.pow(w, 1.5)) * RAD,
    lon: (WGS84_A / Math.sqrt(w)) * Math.cos(lat * RAD) * RAD,
  };
}

/** Difference in longitude, correct across the 180° line. */
function deltaLon(from: number, to: number) {
  return ((((to - from + 180) % 360) + 360) % 360) - 180;
}

/** Straight-line ground distance. Accurate to well under a yard at golf distances. */
export function distanceMetres(a: LatLon, b: LatLon): number {
  const m = metresPerDegree((a.lat + b.lat) / 2);
  return Math.hypot((b.lat - a.lat) * m.lat, deltaLon(a.lon, b.lon) * m.lon);
}

export function distanceYards(a: LatLon, b: LatLon): number {
  return distanceMetres(a, b) * YARDS_PER_METRE;
}

export interface Projection {
  toXY(p: LatLon): XY;
  toLatLon(p: XY): LatLon;
}

/** Flat map around an origin. Good within a few miles, which covers any one hole. */
export function projectionAt(origin: LatLon): Projection {
  const m = metresPerDegree(origin.lat);
  return {
    toXY: (p) => ({ x: deltaLon(origin.lon, p.lon) * m.lon, y: (p.lat - origin.lat) * m.lat }),
    toLatLon: (p) => ({ lat: origin.lat + p.y / m.lat, lon: origin.lon + p.x / m.lon }),
  };
}

export const dist = (a: XY, b: XY) => Math.hypot(b.x - a.x, b.y - a.y);

export interface LineHit {
  /** Metres from the start of the line to the closest point on it. */
  along: number;
  /** Metres from the point to the line. */
  away: number;
  /** Which side of the line the point is on, looking along it. */
  side: 'left' | 'right';
}

export function lineLength(line: XY[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += dist(line[i - 1]!, line[i]!);
  return total;
}

/** Closest place on a line to a point. */
export function nearestOnLine(p: XY, line: XY[]): LineHit {
  let best: LineHit = { along: 0, away: line.length ? dist(p, line[0]!) : Infinity, side: 'left' };
  let travelled = 0;
  let found = false;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const len = dist(a, b);
    if (len === 0) continue;
    const dx = (b.x - a.x) / len;
    const dy = (b.y - a.y) / len;
    const t = Math.min(len, Math.max(0, (p.x - a.x) * dx + (p.y - a.y) * dy));
    const away = Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
    if (!found || away < best.away) {
      const cross = dx * (p.y - a.y) - dy * (p.x - a.x);
      best = { along: travelled + t, away, side: cross >= 0 ? 'left' : 'right' };
      found = true;
    }
    travelled += len;
  }
  return best;
}

/** How far along a line a point is, going negative behind its start. */
export function progress(p: XY, line: XY[], hit = nearestOnLine(p, line)): number {
  const a = line[0]!;
  const b = line.find((q) => dist(a, q) > 0);
  if (hit.along > 0 || !b) return hit.along;
  const len = dist(a, b);
  return Math.min(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len);
}

/** A grid of points covering a strip either side of a line. */
export function strip(line: XY[], halfWidth: number, step: number): XY[] {
  const out: XY[] = [];
  const points = densify(line, step);
  for (let i = 0; i < points.length; i++) {
    const a = points[Math.max(0, i - 1)]!;
    const b = points[Math.min(points.length - 1, i + 1)]!;
    const len = dist(a, b);
    if (len === 0) continue;
    const nx = (b.y - a.y) / len;
    const ny = -(b.x - a.x) / len;
    for (let off = -halfWidth; off <= halfWidth; off += step) out.push({ x: points[i]!.x + nx * off, y: points[i]!.y + ny * off });
  }
  return out;
}

/** Adds points so that no gap is longer than `step` metres. */
export function densify(line: XY[], step: number): XY[] {
  if (line.length === 0) return [];
  const out: XY[] = [line[0]!];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const n = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}

export function pointInRing(p: XY, ring: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Middle of an area, weighted by its shape (not by how many points were drawn). */
export function centroid(ring: XY[]): XY {
  // Measured from the first point so that large coordinates don't lose precision.
  const o = ring[0]!;
  let area = 0;
  let x = 0;
  let y = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = ring[j]!.x - o.x;
    const ay = ring[j]!.y - o.y;
    const bx = ring[i]!.x - o.x;
    const by = ring[i]!.y - o.y;
    const c = ax * by - bx * ay;
    area += c;
    x += (ax + bx) * c;
    y += (ay + by) * c;
  }
  if (Math.abs(area) < 1e-6) {
    const n = ring.length;
    return { x: ring.reduce((s, p) => s + p.x, 0) / n, y: ring.reduce((s, p) => s + p.y, 0) / n };
  }
  return { x: o.x + x / (3 * area), y: o.y + y / (3 * area) };
}

/** Distances from `from`, looking towards `through`, at which the line of sight crosses the edge of an area. */
export function crossings(from: XY, through: XY, ring: XY[]): number[] {
  const len = dist(from, through);
  if (len === 0) return [];
  const dx = (through.x - from.x) / len;
  const dy = (through.y - from.y) / len;
  const out: number[] = [];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = ring[j]!.x - from.x;
    const ay = ring[j]!.y - from.y;
    const bx = ring[i]!.x - from.x;
    const by = ring[i]!.y - from.y;
    const sa = dx * ay - dy * ax;
    const sb = dx * by - dy * bx;
    if (sa >= 0 === sb >= 0) continue;
    const k = sa / (sa - sb);
    const t = (ax + (bx - ax) * k) * dx + (ay + (by - ay) * k) * dy;
    if (t > 0) out.push(t);
  }
  return out.sort((a, b) => a - b);
}
