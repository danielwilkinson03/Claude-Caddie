// The maths behind the course preview: which tees a hole has, how long it plays from each, and each planned shot.
// Everything is measured on the map, so nothing here needs GPS.

import { centroid, dist, distanceMetres, distanceYards, lineLength, nearestOnLine, pointInRing, progress, projectionAt, YARDS_PER_METRE } from './geo';
import type { XY } from './geo';
import type { LatLon } from '../types';
import { mainRing } from './osm';
import type { Course, CourseHole } from './osm';

/** Enough for a par 5 with a lay-up. More would hide the hole. */
export const MAX_SPOTS = 3;

/** A tee box further than this to the side of the playing line belongs to another hole. */
const TEE_SIDE_M = 40;
/** Back tees can be well behind where the map starts the hole. */
const TEE_BEHIND_M = 90;
/** Forward tees are in the first part of a hole. Anything later is probably the next hole's tee. */
const TEE_SHARE = 0.4;
/** Tee boxes that play this close to the same length are shown as one. */
const SAME_TEE_YD = 5;
/** A saved tee still matches when a map update has moved it by less than this. */
const MOVED_TEE_M = 10;

export interface Tee {
  at: LatLon;
  /** Length of the hole from here along the playing line, measured on the map. */
  yards: number;
}

/** Middle of the green: the map's own, or the one he marked himself. */
export function greenMiddle(hole: CourseHole, mark: LatLon | null): LatLon | null {
  if (!hole.line) return null;
  const flat = projectionAt(hole.line[0]!);
  const ring = hole.green && mainRing(hole.green, flat.toXY);
  return ring ? flat.toLatLon(centroid(ring)) : mark;
}

/** From a point to the end of a line, joining it at the next corner ahead. */
function lengthFrom(p: XY, line: XY[]): number {
  const along = progress(p, line);
  let travelled = 0;
  for (let i = 1; i < line.length; i++) {
    travelled += dist(line[i - 1]!, line[i]!);
    if (travelled > along) return dist(p, line[i]!) + lineLength(line.slice(i));
  }
  return dist(p, line[line.length - 1]!);
}

/** Metres from a tee box to a hole it could belong to, or null when it isn't placed like one of that hole's tees. */
function teeAway(p: XY, line: XY[]): number | null {
  const { away } = nearestOnLine(p, line);
  const along = progress(p, line);
  if (along < -TEE_BEHIND_M || along > lineLength(line) * TEE_SHARE) return null;
  // Behind the start, only the distance to the side says whether it lines up with the hole.
  const side = along < 0 ? Math.sqrt(Math.max(0, away * away - along * along)) : away;
  return side > TEE_SIDE_M ? null : away;
}

/**
 * What a hole's plan is saved under. It is the map's own hole id, except that the second time round a nine
 * gets plans of its own.
 */
export function planId(course: Course, hole: CourseHole): string {
  const first = course.holes.find((h) => h.wayId === hole.wayId)!;
  return first.number === hole.number ? String(hole.wayId) : `${hole.wayId}#${hole.number}`;
}

/**
 * The tee boxes drawn for a hole. `neighbours` are all the holes on the property, whose tees must not be offered here.
 * The first is where the map starts the hole, then the others, longest first. */
export function teesFor(course: Course, hole: CourseHole, mark: LatLon | null = null, neighbours: CourseHole[] = course.holes): Tee[] {
  if (!hole.line) return [];
  const start = hole.line[0]!;
  const flat = projectionAt(start);
  const middle = greenMiddle(hole, mark);
  const line = hole.line.map(flat.toXY);
  if (middle) line[line.length - 1] = flat.toXY(middle);
  const tee = (p: XY): Tee => ({ at: flat.toLatLon(p), yards: Math.round(lengthFrom(p, line) * YARDS_PER_METRE) });
  const tees: Tee[] = [{ at: start, yards: tee(line[0]!).yards }];
  const others = neighbours.filter((h) => h.line && h.wayId !== hole.wayId).map((h) => h.line!.map(flat.toXY));
  const boxes = course.features
    .filter((f) => f.kind === 'tee')
    .flatMap((f) => f.rings.map((r) => r.map(flat.toXY)))
    .filter((ring) => !pointInRing(line[0]!, ring))
    .map(centroid)
    .filter((p) => {
      const away = teeAway(p, line);
      return away !== null && others.every((o) => (teeAway(p, o) ?? Infinity) >= away);
    })
    .map(tee)
    .sort((a, b) => b.yards - a.yards);
  for (const t of boxes) if (tees.every((have) => Math.abs(have.yards - t.yards) >= SAME_TEE_YD)) tees.push(t);
  return tees;
}

/** The tee he picked, if the map still has it. */
export function pickedTee(tees: Tee[], saved: LatLon | null): Tee | null {
  if (saved) {
    const away = (t: Tee) => distanceMetres(t.at, saved);
    const nearest = [...tees].sort((a, b) => away(a) - away(b))[0];
    if (nearest && away(nearest) < MOVED_TEE_M) return nearest;
  }
  return tees[0] ?? null;
}

/** A spot closer than this is as good as reached. */
const REACHED_M = 9;

export interface PlannedSpot {
  at: LatLon;
  /** Its number in the plan, from 1. */
  number: number;
}

/** The planned spots he hasn't reached or passed yet. All of them when it isn't known where he is on the hole. */
export function spotsAhead(line: LatLon[], me: LatLon | null, spots: LatLon[]): PlannedSpot[] {
  const all = spots.map((at, i) => ({ at, number: i + 1 }));
  if (!me) return all;
  const flat = projectionAt(line[0]!);
  const xy = line.map(flat.toXY);
  const mine = progress(flat.toXY(me), xy);
  // Everything outside a corner is level with it, so a spot level with him may still be ahead and stays.
  return all.filter(({ at }) => distanceMetres(me, at) > REACHED_M && progress(flat.toXY(at), xy) >= mine);
}

export interface Leg {
  from: LatLon;
  to: LatLon;
  yards: number;
}

/** Each planned shot in a straight line, ending at the middle of the green when it is known. */
export function legsOf(tee: LatLon, spots: LatLon[], green: LatLon | null): Leg[] {
  const stops = [tee, ...spots, ...(green ? [green] : [])];
  return stops.slice(1).map((to, i) => ({ from: stops[i]!, to, yards: Math.round(distanceYards(stops[i]!, to)) }));
}
