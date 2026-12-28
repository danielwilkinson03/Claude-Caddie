// Works out what to show for one hole from where Daniel is standing.
// Anything that can't be measured honestly comes back as null, never as an estimate.

import { centroid, crossings, densify, dist, distanceMetres, lineLength, nearestOnLine, pointInRing, progress, projectionAt, strip, YARDS_PER_METRE } from './geo';
import type { GpsFix } from '../types';
import type { LatLon, XY } from './geo';
import { mainRing } from './osm';
import type { Course, CourseHole, Feature } from './osm';

/** Beyond this a phone's position is too vague to pick a club from. */
export const ROUGH_GPS_M = 10;
/** Beyond this the position is no use at all, so no distances are shown. */
export const USELESS_GPS_M = 30;
export const OLD_FIX_MS = 20_000;
export const DEAD_FIX_MS = 60_000;
/** Further than this from the hole, Daniel isn't playing it. */
const AWAY_M = 700;
/** How far either side of the playing line a hazard still matters. */
const IN_PLAY_M = 45;
/** Hazards of one kind on one side, closer together than this, are shown as one. */
const MERGE_M = 15;

export type GpsState =
  | { state: 'none' }
  | { state: 'old'; seconds: number }
  | { state: 'useless'; yards: number }
  | { state: 'rough'; yards: number; seconds: number | null }
  | { state: 'good'; yards: number };

export function judgeGps(fix: GpsFix | null, now: number): GpsState {
  if (!fix || !Number.isFinite(fix.lat) || !Number.isFinite(fix.lon)) return { state: 'none' };
  const age = now - fix.at;
  if (!(age < DEAD_FIX_MS)) return { state: 'old', seconds: Math.round(age / 1000) };
  // A phone that doesn't report its accuracy can't be trusted for a distance.
  if (!(fix.accuracyM >= 0 && fix.accuracyM <= USELESS_GPS_M))
    return { state: 'useless', yards: Math.round(fix.accuracyM * YARDS_PER_METRE) };
  const yards = Math.max(1, Math.round(fix.accuracyM * YARDS_PER_METRE));
  const old = age >= OLD_FIX_MS;
  if (old || fix.accuracyM > ROUGH_GPS_M) return { state: 'rough', yards, seconds: old ? Math.round(age / 1000) : null };
  return { state: 'good', yards };
}

export interface GreenDistances {
  front: number | null;
  center: number;
  back: number | null;
  onGreen: boolean;
}

export interface Hazard {
  kind: 'bunker' | 'water';
  side: 'left' | 'right' | 'across';
  count: number;
  /** Yards to the nearest edge. */
  reach: number;
  /** Yards to be past it, or null when the far edge isn't on the map. */
  carry: number | null;
  /** Nearest edge, for the marker on the map. */
  at: LatLon;
}

/** To a green middle he marked himself. Its edges aren't known, so there is no front or back. */
export function markedGreen(from: LatLon, mark: LatLon): GreenDistances | null {
  const metres = distanceMetres(from, mark);
  return metres > AWAY_M ? null : { front: null, center: yd(metres), back: null, onGreen: false };
}

export interface HoleDistances {
  /** Too far from the hole for distances to mean anything. */
  away: boolean;
  green: GreenDistances | null;
  hazards: Hazard[];
}

const yd = (m: number) => Math.round(m * YARDS_PER_METRE);

export function greenDistances(from: LatLon, green: Feature): GreenDistances | null {
  const p = projectionAt(from);
  const ring = mainRing(green, p.toXY);
  if (!ring) return null;
  const me = { x: 0, y: 0 };
  const middle = centroid(ring);
  const center = yd(dist(me, middle));
  if (pointInRing(me, ring)) return { front: null, center, back: null, onGreen: true };
  const hits = crossings(me, middle, ring);
  if (hits.length < 2) return { front: null, center, back: null, onGreen: false };
  return { front: yd(hits[0]!), center, back: yd(hits[hits.length - 1]!), onGreen: false };
}

interface Found {
  kind: 'bunker' | 'water';
  side: Hazard['side'];
  near: number;
  far: number;
  open: boolean;
  at: XY;
}

function findHazard(f: Feature, me: XY, line: XY[], myAlong: number, end: number, area: XY[], toXY: (p: LatLon) => XY): Found | null {
  let near = Infinity;
  let far = -Infinity;
  let at: XY | null = null;
  let left = false;
  let right = false;
  let pastGreen = false;
  const rings = f.rings.map((r) => r.map(toXY));
  const see = (q: XY) => {
    const hit = nearestOnLine(q, line);
    if (hit.away > IN_PLAY_M || progress(q, line, hit) < myAlong) return;
    // Within a few yards of the line counts as both sides: it has to be played over.
    if (hit.away < 4) left = right = true;
    else if (hit.side === 'left') left = true;
    else right = true;
    if (hit.along >= end - 0.01) pastGreen = true;
    const d = dist(me, q);
    if (d < near) {
      near = d;
      at = q;
    }
    if (d > far) far = d;
  };
  for (const path of [...rings, ...f.lines.map((l) => l.map(toXY))]) densify(path, 2).forEach(see);
  if (!at) return null;
  // The edge alone isn't enough: a wide lake's far shore can be the only edge that lies beyond the strip in play.
  for (const q of area) if (rings.some((r) => pointInRing(q, r))) see(q);
  const open =
    f.lines.length > 0 ||
    // Water that runs on past the green has no far side worth carrying to.
    (f.kind === 'water' && pastGreen) ||
    rings.some((r) => pointInRing(me, r));
  return { kind: f.kind === 'bunker' ? 'bunker' : 'water', side: left && right ? 'across' : left ? 'left' : 'right', near, far, open, at };
}

export function hazardsAhead(from: LatLon, hole: CourseHole, features: Feature[]): Hazard[] {
  if (!hole.line) return [];
  const p = projectionAt(from);
  const me = { x: 0, y: 0 };
  const line = hole.line.map(p.toXY);
  const end = lineLength(line);
  const myAlong = Math.min(progress(me, line), end - 1);
  const area = strip(line, IN_PLAY_M, 3);
  const found = features
    .filter((f) => f.kind === 'bunker' || f.kind === 'water')
    .map((f) => findHazard(f, me, line, myAlong, end, area, p.toXY))
    .filter((f): f is Found => f !== null)
    .sort((a, b) => a.near - b.near);

  const merged: (Found & { count: number })[] = [];
  for (const f of found) {
    // Bunkers merge into a cluster. Water only merges when both edges start at about the same place,
    // so a second pond further on keeps its own distance.
    const m = merged.find(
      (x) => x.kind === f.kind && x.side === f.side && f.near <= (f.kind === 'bunker' ? x.far : x.near) + MERGE_M,
    );
    if (m) {
      m.far = Math.max(m.far, f.far);
      m.open ||= f.open;
      m.count++;
    } else merged.push({ ...f, count: 1 });
  }
  return merged.map((m) => ({
    kind: m.kind,
    side: m.side,
    count: m.count,
    reach: yd(m.near),
    carry: m.open ? null : yd(m.far),
    at: p.toLatLon(m.at),
  }));
}

export function measureHole(from: LatLon, course: Course, hole: CourseHole, mark: LatLon | null = null): HoleDistances {
  if (!hole.line) return { away: false, green: null, hazards: [] };
  const p = projectionAt(from);
  if (nearestOnLine({ x: 0, y: 0 }, hole.line.map(p.toXY)).away > AWAY_M) return { away: true, green: null, hazards: [] };
  return {
    away: false,
    // The map's own green is better than a mark, because it has edges.
    green: hole.green ? greenDistances(from, hole.green) : mark && markedGreen(from, mark),
    hazards: hazardsAhead(from, hole, course.features),
  };
}

/**
 * The few hazards worth screen space, nearest first. On a long shot, ones he will easily fly only fill spare slots.
 * On an approach, everything short of the green matters.
 */
export function pickHazards(all: Hazard[], max: number, toGreen: number | null): Hazard[] {
  if (all.length <= max) return all;
  const easy = (h: Hazard) => (toGreen === null || toGreen > 200) && h.carry !== null && h.carry < 80;
  const chosen = [...all.filter((h) => !easy(h)), ...all.filter(easy)].slice(0, max);
  return all.filter((h) => chosen.includes(h));
}
