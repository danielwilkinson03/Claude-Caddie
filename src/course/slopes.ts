// Which way each green tilts, worked out from the US Geological Survey's height data and saved for use without signal.
// Only laser-surveyed ground is detailed enough: the 10 metre map has a handful of heights on a whole green.

import { useEffect } from 'react';
import { store, useDoc } from '../storage/store';
import type { GreenSlopes, LatLon } from '../types';
import type { SavedCourse } from './download';
import { dist, nearestOnLine, pointInRing, projectionAt } from './geo';
import type { XY } from './geo';
import { mainRing } from './osm';
import type { Feature } from './osm';
import { coursesIn, propertyId } from './saved';

const SERVICE = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/getSamples';
const TIMEOUT_MS = 30_000;
const RETRY_MS = 2 * 60_000;
const SLOWEST_RETRY_MS = 60 * 60_000;

/** Heights this close together show the shape of a green. */
const SPACING_M = 2;
/** The edge is left out, because the ground often falls away there and the outline can be a little off. */
const EDGE_M = 1.5;
/** Ground surveyed more coarsely than this can't show a green's tilt. */
const COARSE_M = 3;
/** No survey is finer than this, so a smaller number is in degrees instead of metres. */
const FINEST_M = 0.1;
const FEWEST_HEIGHTS = 20;
/** A tilt has to explain at least this share of the ups and downs. Less, and the green falls more than one way. */
const SHARE_EXPLAINED = 0.5;
/** On a green flatter than this there is little to explain, so it is level if it is also this smooth. */
const LEVEL_PERCENT = 1;
const SMOOTH_M = 0.08;
/** No green is steeper than this overall, so the heights must be of something else, such as a bank or a bridge. */
const STEEPEST_PERCENT = 8;
/** Heights this far off the tilt on average, even on a tiered green, mean a bank, a bridge or a bad reading is among them. */
const ROUGHEST_M = 0.3;

export type Tilt = GreenSlopes['greens'][number];

/** A height in metres, and how far apart the survey's heights are there. Null where there are none. */
export interface Height {
  metres: number;
  spacingM: number;
}
export type LoadHeights = (points: LatLon[]) => Promise<(Height | null)[]>;

/** Best flat surface through the heights. Null when they are too few, too coarse, or don't lie along one tilt. */
export function tiltOf(points: XY[], heights: (Height | null)[]): Tilt {
  const found = points.flatMap((p, i) => {
    const h = heights[i];
    return h && h.spacingM <= COARSE_M ? [{ ...p, z: h.metres }] : [];
  });
  // Heights over only part of a green say nothing about the rest.
  if (found.length < FEWEST_HEIGHTS || found.length < points.length * 0.9) return null;
  const mean = (pick: (p: XY & { z: number }) => number) => found.reduce((s, p) => s + pick(p), 0) / found.length;
  const [mx, my, mz] = [mean((p) => p.x), mean((p) => p.y), mean((p) => p.z)];
  const sum = (pick: (x: number, y: number, z: number) => number) => found.reduce((s, p) => s + pick(p.x - mx, p.y - my, p.z - mz), 0);
  const [xx, yy, xy] = [sum((x) => x * x), sum((_, y) => y * y), sum((x, y) => x * y)];
  const [xz, yz] = [sum((x, _, z) => x * z), sum((_, y, z) => y * z)];
  const det = xx * yy - xy * xy;
  if (!(det > 1e-6 * xx * yy)) return null;
  const east = (xz * yy - yz * xy) / det;
  const north = (yz * xx - xz * xy) / det;
  const percent = Math.hypot(east, north) * 100;
  const all = sum((_x, _y, z) => z * z);
  const left = sum((x, y, z) => (z - east * x - north * y) ** 2);
  const off = Math.sqrt(left / found.length);
  const bumpy = percent >= LEVEL_PERCENT || off > SMOOTH_M;
  if (percent > STEEPEST_PERCENT || off > ROUGHEST_M || (bumpy && left > all * (1 - SHARE_EXPLAINED))) return null;
  const downhillDeg = ((Math.atan2(-east, -north) * 180) / Math.PI + 360) % 360;
  return { downhillDeg: Math.round(downhillDeg), percent: Math.round(percent * 10) / 10 };
}

/** Places to ask for a height, spread over the green. */
export function gridOn(green: Feature): { flat: XY[]; places: LatLon[] } {
  const p = projectionAt(green.rings[0]?.[0] ?? { lat: 0, lon: 0 });
  const ring = mainRing(green, p.toXY);
  if (!ring) return { flat: [], places: [] };
  const [xs, ys] = [ring.map((q) => q.x), ring.map((q) => q.y)];
  const flat: XY[] = [];
  // A practice green drawn as one with the real one, or a mapping slip, could be huge.
  const step = Math.max(SPACING_M, dist({ x: Math.min(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.max(...ys) }) / 25);
  for (let x = Math.min(...xs) + step / 2; x < Math.max(...xs); x += step)
    for (let y = Math.min(...ys) + step / 2; y < Math.max(...ys); y += step)
      if (pointInRing({ x, y }, ring) && nearestOnLine({ x, y }, ring).away >= EDGE_M) flat.push({ x, y });
  return { flat, places: flat.map(p.toLatLon) };
}

interface Reply {
  samples?: { locationId: number; value: string; resolution: number }[];
}

/** Reads the service's answer, which leaves out places it has no height for and may be in any order. */
export function readReply(reply: Reply, count: number): (Height | null)[] {
  if (!Array.isArray(reply.samples)) throw new Error('No heights in the answer');
  const out: (Height | null)[] = Array.from({ length: count }, () => null);
  for (const { locationId, value, resolution } of reply.samples) {
    const metres = value === '' ? NaN : Number(value);
    if (locationId in out && metres > -450 && metres < 9000 && resolution >= FINEST_M) out[locationId] = { metres, spacingM: resolution };
  }
  return out;
}

const loadHeights: LoadHeights = async (places) => {
  const body = new URLSearchParams({
    geometry: JSON.stringify({ points: places.map((p) => [+p.lon.toFixed(7), +p.lat.toFixed(7)]), spatialReference: { wkid: 4326 } }),
    geometryType: 'esriGeometryMultipoint',
    returnFirstValueOnly: 'true',
    interpolation: 'RSP_BilinearInterpolation',
    f: 'json',
  });
  const reply = await fetch(SERVICE, { method: 'POST', body, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!reply.ok) throw new Error(`HTTP ${reply.status}`);
  return readReply((await reply.json()) as Reply, places.length);
};

/** A few at a time, to go easy on a free public service that can take several seconds for each green. */
const AT_ONCE = 4;

/**
 * The tilt of the mapped greens on a property, one item for each of its courses. `have` gives the ones already known,
 * and the next few that are missing are asked about. Any that are still not known are left out.
 */
export async function findSlopes(
  saved: SavedCourse, have: (courseId: string) => GreenSlopes | undefined = () => undefined, load: LoadHeights = loadHeights, now = Date.now(),
): Promise<GreenSlopes[]> {
  const tilts = new Map<string, Tilt>();
  const courses = coursesIn(saved);
  for (const c of courses)
    for (const h of c.holes) {
      const known = h.green && knownTilt(have(c.id), saved, h.number);
      if (known !== undefined && h.green) tilts.set(h.green.id, known);
    }
  const missing = new Map(courses.flatMap((c) => c.holes.flatMap(({ green }) => (green && !tilts.has(green.id) ? [[green.id, green] as const] : []))));
  await Promise.all(
    [...missing.values()].slice(0, AT_ONCE).map(async (green) => {
      const { flat, places } = gridOn(green);
      const heights = places.length < FEWEST_HEIGHTS ? [] : await load(places).catch(() => undefined);
      if (heights) tilts.set(green.id, tiltOf(flat, heights));
    }),
  );
  return courses.map((c) => ({
    id: c.id,
    format: 1,
    fetchedAt: now,
    greens: Object.fromEntries(c.holes.flatMap((h) => (h.green && tilts.has(h.green.id) ? [[h.number, tilts.get(h.green.id)!]] : []))),
  }));
}

/** Undefined when it hasn't been found. A newer map can number the holes differently, so older slopes no longer count. */
export function knownTilt(slopes: GreenSlopes | undefined, saved: SavedCourse | undefined, hole: number): Tilt | undefined {
  return slopes && saved && slopes.fetchedAt >= saved.downloadedAt ? slopes.greens[hole] : undefined;
}

const savedCourse = (courseId: string) => store.get<string, SavedCourse>('courses', propertyId(courseId));

export const getTilt = (courseId: string, hole: number) => knownTilt(store.get('greenSlopes', courseId), savedCourse(courseId), hole);

export function useTilt(courseId: string, hole: number) {
  return knownTilt(useDoc('greenSlopes', courseId), useDoc<string, SavedCourse>('courses', propertyId(courseId)), hole);
}

/** When to ask again about each course, and how many times it has failed. Saving something else in the app doesn't ask sooner. */
const waits = new Map<string, { until: number; fails: number }>();

const isDone = (saved: SavedCourse) =>
  coursesIn(saved).every((c) => c.holes.every((h) => !h.green || knownTilt(store.get('greenSlopes', c.id), saved, h.number) !== undefined));

async function fill(saved: SavedCourse) {
  const { until, fails } = waits.get(saved.id) ?? { until: 0, fails: 0 };
  if (Date.now() < until || isDone(saved)) return;
  waits.set(saved.id, { until: Infinity, fails });
  try {
    // Saved as it goes, because he may only have the app open for a moment.
    for (let known = 0; !isDone(saved); ) {
      const drawing = store.get('courseDrawings', saved.id);
      const found = await findSlopes(saved, (id) => store.get('greenSlopes', id));
      const now = found.reduce((n, s) => n + Object.keys(s.greens).length, 0);
      // He may have removed or updated the course, or moved a green, while this was running.
      if (now <= known || store.get('courseDrawings', saved.id) !== drawing || savedCourse(saved.id)?.downloadedAt !== saved.downloadedAt) break;
      known = now;
      await store.putAll(found.map((value) => ({ collection: 'greenSlopes', id: value.id, value })));
    }
  } finally {
    // A course the service can't answer for is asked about less and less.
    waits.set(saved.id, { until: Date.now() + Math.min(RETRY_MS * 2 ** fails, SLOWEST_RETRY_MS) - 1000, fails: fails + 1 });
  }
}

/** Finds any missing green slopes in the background, now and every couple of minutes until they arrive. */
export function useSlopeDownloads(courses: SavedCourse[]) {
  useEffect(() => {
    const go = () => {
      if (navigator.onLine) for (const course of courses) void fill(course).catch(() => undefined);
    };
    go();
    const timer = setInterval(go, RETRY_MS);
    window.addEventListener('online', go);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', go);
    };
  }, [courses]);
}
