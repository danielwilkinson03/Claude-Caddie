// The maths behind the map tools: club lines, pointing at the green, and describing which way a green tilts.

import type { ClubDistance } from '../clubs/clubs';
import type { LatLon } from '../types';
import { densify, dist, distanceYards, nearestOnLine, progress, projectionAt, YARDS_PER_METRE } from './geo';

/** Degrees clockwise from north, looking from one place to another. */
export function bearingTo(from: LatLon, to: LatLon): number {
  const { x, y } = projectionAt(from).toXY(to);
  return round360((Math.atan2(x, y) * 180) / Math.PI);
}

/** Nearer than this, a few steps would swing the view round, so the way the hole plays is used. */
const BESIDE_YD = 45;

/** The way he looks at a green, which decides what counts as its front, back, left and right. */
export function facingGreen(me: LatLon | null, middle: LatLon, line: LatLon[] | null): number {
  if (me && distanceYards(me, middle) > BESIDE_YD) return bearingTo(me, middle);
  const before = [...(line ?? [])].reverse().find((p) => distanceYards(p, middle) > BESIDE_YD);
  return before ? bearingTo(before, middle) : 0;
}

const round360 = (deg: number) => ((deg % 360) + 360) % 360;

/** How far to turn to face `bearing`, from -180 (left) to 180 (right). */
export const turnTo = (bearing: number, heading: number) => round360(bearing - heading + 180) - 180;

/** How far a line runs either side of the way the hole plays. */
const LINE_HALF_YD = 32;
const LINE_HALF_DEG = 35;
/** A club that carries further than this past the middle of the green isn't one he would hit. */
const PAST_GREEN_YD = 25;

export interface ClubLine {
  name: string;
  yards: number;
  /** A curve every point of which is `yards` from him, from left to right. */
  points: LatLon[];
}

/** Where each club's usual distance reaches from here, following the hole round a dogleg. Longest first. */
export function clubLines(me: LatLon, line: LatLon[], green: LatLon | null, clubs: ClubDistance[]): ClubLine[] {
  const flat = projectionAt(me);
  const here = { x: 0, y: 0 };
  const hole = line.map(flat.toXY);
  const along = progress(here, hole);
  const { away } = nearestOnLine(here, hole);
  const end = green ? flat.toXY(green) : hole[hole.length - 1]!;
  const ahead = [...densify(hole, 2).filter((p) => nearestOnLine(p, hole).along > along), end];
  return clubs
    .filter((c) => c.yards > 0 && c.yards <= dist(here, end) * YARDS_PER_METRE + PAST_GREEN_YD)
    .sort((a, b) => b.yards - a.yards)
    .map(({ club, yards }) => {
      const metres = yards / YARDS_PER_METRE;
      // Well off to the side, a short club can't get back to the way the hole plays, so it goes toward the green.
      const toward = (away <= metres / 2 && ahead.find((p) => dist(here, p) >= metres)) || end;
      const middle = Math.atan2(toward.x, toward.y);
      const half = Math.min((LINE_HALF_DEG * Math.PI) / 180, LINE_HALF_YD / yards);
      const points = Array.from({ length: 13 }, (_, i) => {
        const a = middle + half * (i / 6 - 1);
        return flat.toLatLon({ x: Math.sin(a) * metres, y: Math.cos(a) * metres });
      });
      return { name: club.name, yards, points };
    });
}

/** Keeps the lines whose labels don't run into one already kept. `y` gives a label's height on screen. */
export function spaced<T>(lines: T[], y: (line: T) => number, gap: number): T[] {
  const kept: T[] = [];
  for (const l of lines) if (kept.every((k) => Math.abs(y(k) - y(l)) >= gap)) kept.push(l);
  return kept;
}

const SIDES = ['back', 'back right', 'right', 'front right', 'front', 'front left', 'left', 'back left'];

/** The side of the green that lies in the direction `deg`, for someone looking at it along `facing`. */
export const sideOf = (deg: number, facing: number) => SIDES[Math.round(round360(deg - facing) / 45) % 8]!;

/** Flatter than this, the fall is too small to help him choose a side. */
const LEVEL_PERCENT = 1;

export function describeTilt(tilt: { downhillDeg: number; percent: number }, facing: number): string {
  if (tilt.percent < LEVEL_PERCENT) return 'Close to level overall.';
  return `High at the ${sideOf(tilt.downhillDeg + 180, facing)}, low at the ${sideOf(tilt.downhillDeg, facing)}. It falls about ${Math.round(tilt.percent)}%.`;
}
