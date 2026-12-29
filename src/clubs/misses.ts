// Where each club really finishes, compared with where he was most likely aiming.
// The app never knows his aim, so everything here is relative to an assumed one, and the screens must say so.

import { densify, dist, distanceYards, progress, projectionAt, YARDS_PER_METRE } from '../course/geo';
import type { XY } from '../course/geo';
import { getNotes, markOf } from '../course/notes';
import type { Course, CourseHole } from '../course/osm';
import { greenMiddle, planId, spotsAhead } from '../course/plan';
import { getCourse } from '../course/saved';
import { shotLength } from '../round/round';
import { store } from '../storage/store';
import type { Club, HolePlan, LatLon, Round } from '../types';
import { bagOf, clubDistance, isPutter, lengthsByClub } from './clubs';

/** Fewer shots than this say more about luck than about the club. */
export const MIN_PATTERN = 10;
/** Older shots stop counting, because his swing changes. */
const NEWEST = 50;
/** Nearer than this is a chip or a pitch, where a few yards of GPS error would look like a wild miss. */
export const NEAR_YD = 50;
/** A target this much further than a club's usual distance is still in reach. */
export const REACH_YD = 15;
/** To a target shorter than this share of the club's usual distance, he was swinging easy. */
const FULL_SHARE = 0.85;
/** A planned spot shorter than this share of a club's usual distance wasn't what he was aiming that club at. */
const SPOT_SHARE = 0.75;
/** After a ball is lost he plays again from the same spot, which would otherwise look like a shot of a yard or two. */
const REPLAYED_YD = 20;
/** Off the aim by less than this counts as on it: a share of the distance, but never finer than GPS can tell. */
const ON_AIM = 0.05;
const ON_AIM_MIN_YD = 5;

export interface Aim {
  at: LatLon;
  yards: number;
  /** His planned spot, the middle of the green, or the middle of the hole when the green is out of reach. */
  kind: 'spot' | 'green' | 'line';
}

/** Where a shot from here with a club that goes `usualYards` would be aimed. Null when the map can't say. */
export function aimFor(from: LatLon, hole: CourseHole, green: LatLon | null, spots: LatLon[], usualYards: number): Aim | null {
  if (!hole.line) return null;
  const spot = spotsAhead(hole.line, from, spots).find((s) => distanceYards(from, s.at) >= NEAR_YD)?.at;
  if (spot) return { at: spot, yards: distanceYards(from, spot), kind: 'spot' };
  if (green && distanceYards(from, green) <= usualYards + REACH_YD) return { at: green, yards: distanceYards(from, green), kind: 'green' };
  const flat = projectionAt(from);
  const me = { x: 0, y: 0 };
  const line = hole.line.map(flat.toXY);
  const mine = progress(me, line);
  let along = 0;
  let before: XY | null = null;
  for (const p of densify(line, 2)) {
    along += before ? dist(before, p) : 0;
    before = p;
    if (along >= mine && dist(me, p) * YARDS_PER_METRE >= usualYards) return { at: flat.toLatLon(p), yards: dist(me, p) * YARDS_PER_METRE, kind: 'line' };
  }
  return null;
}

/** One finished shot, measured along and across the line to the aim. */
export interface TrackedShot {
  aim: Aim['kind'];
  aimYards: number;
  /** Yards gone towards the aim. */
  along: number;
  /** Yards to the right of the line to it. Left is negative. */
  side: number;
  /** A full swing, rather than an easy one to something close. */
  full: boolean;
}

/** What the app knows about a hole a round was played on. */
export interface MapLookup {
  course: (courseId: string) => Course | null;
  mark: (courseId: string, hole: number) => LatLon | null;
  plan: (id: string) => HolePlan | undefined;
}

export const SAVED: MapLookup = {
  course: getCourse,
  mark: (courseId, hole) => markOf(getNotes(courseId), hole),
  plan: (id) => store.get('holePlans', id),
};

export interface MissPattern {
  /** Newest last. Only shots whose aim could be worked out. */
  shots: TrackedShot[];
  enough: boolean;
  left: number;
  onLine: number;
  right: number;
  /** The middle shot's yards to the right of the aim. Left is negative. */
  middleSide: number;
  /** The side he misses on clearly more often than chance would explain. */
  usualMiss: 'left' | 'right' | null;
  /** Only shots at a green or a planned spot can finish short or long. */
  short: number;
  pinHigh: number;
  long: number;
}

const middle = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length === 0 ? 0 : s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

const tolerance = (yards: number) => Math.max(ON_AIM_MIN_YD, yards * ON_AIM);

export function patternOf(all: TrackedShot[]): MissPattern {
  const shots = all.slice(-NEWEST);
  const count = (test: (s: TrackedShot) => boolean) => shots.filter(test).length;
  const left = count((s) => s.side < -tolerance(s.aimYards));
  const right = count((s) => s.side > tolerance(s.aimYards));
  const aimedAt = (test: (s: TrackedShot) => boolean) => count((s) => s.aim !== 'line' && test(s));
  const short = aimedAt((s) => s.along - s.aimYards < -tolerance(s.aimYards));
  const long = aimedAt((s) => s.along - s.aimYards > tolerance(s.aimYards));
  const enough = shots.length >= MIN_PATTERN;
  const clear = enough && Math.abs(right - left) >= Math.max(shots.length / 4, 1.5 * Math.sqrt(left + right));
  return {
    shots, enough, left, right, short, long,
    onLine: shots.length - left - right,
    pinHigh: aimedAt(() => true) - short - long,
    middleSide: Math.round(middle(shots.map((s) => s.side))),
    usualMiss: clear ? (right > left ? 'right' : 'left') : null,
  };
}

/** The miss pattern of every club in the bag that has shots to go on, by club id. */
export function missPatterns(clubs: Club[], rounds: Round[], maps: MapLookup = SAVED): Map<string, MissPattern> {
  const lengths = lengthsByClub(rounds);
  const usual = new Map(
    bagOf(clubs)
      .filter((c) => !isPutter(c))
      .map((c) => [c.id, clubDistance(c, lengths)?.yards ?? middle(lengths.get(c.id) ?? [])]),
  );
  const found = new Map<string, TrackedShot[]>();
  for (const round of [...rounds].sort((a, b) => a.startedAt - b.startedAt)) {
    const course = round.courseId ? maps.course(round.courseId) : null;
    if (!course) continue;
    for (const hole of course.holes) {
      const shots = hole.line ? round.shots.filter((s) => s.hole === hole.number) : [];
      if (!shots.length) continue;
      const green = greenMiddle(hole, maps.mark(course.id, hole.number));
      const plan = maps.plan(planId(course, hole));
      // A plan made or changed since says nothing about where he aimed that day.
      const spots = plan?.savedAt !== undefined && plan.savedAt < round.startedAt ? plan.spots : [];
      for (const shot of shots) {
        const usualYards = shot.club ? usual.get(shot.club) : undefined;
        const { yards } = shotLength(shot);
        if (!usualYards || yards === null || yards < REPLAYED_YD || shot.mishit) continue;
        const fits = spots.filter((s) => {
          const away = distanceYards(shot.start!, s);
          return away >= usualYards * SPOT_SHARE && away <= usualYards + REACH_YD;
        });
        const aim = aimFor(shot.start!, hole, green, fits, usualYards);
        if (!aim || aim.yards < NEAR_YD) continue;
        const flat = projectionAt(shot.start!);
        const to = flat.toXY(aim.at);
        const end = flat.toXY(shot.end!);
        const long = Math.hypot(to.x, to.y);
        const tracked: TrackedShot = {
          aim: aim.kind,
          aimYards: aim.yards,
          along: ((end.x * to.x + end.y * to.y) / long) * YARDS_PER_METRE,
          side: ((end.x * to.y - end.y * to.x) / long) * YARDS_PER_METRE,
          full: aim.yards >= usualYards * FULL_SHARE,
        };
        found.set(shot.club!, [...(found.get(shot.club!) ?? []), tracked]);
      }
    }
  }
  return new Map([...found].map(([id, shots]) => [id, patternOf(shots)]));
}

/** What Claude is told about one club. Null until there are enough shots to mean anything. */
export function missesForClaude(pattern: MissPattern | undefined) {
  if (!pattern?.enough) return null;
  const { shots, left, onLine, right, middleSide, usualMiss, short, pinHigh, long } = pattern;
  return {
    shotsCompared: shots.length,
    missedLeft: left, onLine, missedRight: right,
    clearMiss: usualMiss ?? 'none',
    [middleSide < 0 ? 'middleShotLeftOfAimYards' : 'middleShotRightOfAimYards']: Math.abs(middleSide),
    finishedShort: short, finishedPinHigh: pinHigh, finishedLong: long,
    note: 'His aim is assumed: a planned spot, the middle of the green, or the middle of the hole when the green was out of reach.',
  };
}
