import { distanceYards, nearestOnLine, pointInRing, projectionAt, YARDS_PER_METRE } from '../course/geo';
import { mainRing, type Course, type CourseHole } from '../course/osm';
import { teesFor } from '../course/plan';
import { isAccurate } from '../gps/gps';
import type { GpsFix, LatLon, Round } from '../types';
import { markedSince, scoreOf, shotsOn } from './round';

/** This close to the middle of a tee box, he is on it. Covers a long box and the few yards GPS is out. */
const ON_TEE_YD = 20;
/** Only past this has he left it, so a wobbling position doesn't count as leaving and coming back. */
const OFF_TEE_YD = 35;
/** A tee this near the hole he is playing could just be where his ball went. */
const CLOSE_TO_HOLE_YD = 40;
const REACHED_GREEN_YD = 10;
/** A chip from here means he was finishing the hole, even if the phone slept while he was on the green. */
const CHIP_YD = 30;
/** Long enough not to be fooled by one odd reading or by walking past. */
const STAY_MS = 4_000;
const STAY_READINGS = 3;
/** The phone may wake up on the tee and have a shot marked before GPS says where it is. */
const WOKE_MS = 10_000;
/** With no reading for this long the phone was asleep, and he may have been anywhere. */
const ASLEEP_MS = 30_000;

/** What the map says about the hole he is playing and the tees of the next one. */
export interface Ground {
  line: LatLon[];
  green: CourseHole['green'];
  tees: LatLon[];
  /** The tees of the hole he is playing. */
  ownTees: LatLon[];
}

/** Null when the map doesn't have both holes. */
export function groundFor(course: Course | null, hole: number, next: number | null, all?: CourseHole[]): Ground | null {
  const now = course?.holes.find((h) => h.number === hole);
  const then = course?.holes.find((h) => h.number === next);
  if (!course || !now?.line || !then?.line) return null;
  const tees = (h: CourseHole) => teesFor(course, h, null, all).map((t) => t.at);
  return { line: now.line, green: now.green, tees: tees(then), ownTees: tees(now) };
}

function lookAround(at: LatLon, { line, green, tees, ownTees }: Ground) {
  const flat = projectionAt(at);
  const me = { x: 0, y: 0 };
  const ring = green && mainRing(green, flat.toXY);
  const inside = !!ring && pointInRing(me, ring);
  const nearest = (spots: LatLon[]) => Math.min(...spots.map((t) => distanceYards(at, t)));
  const toGreen = inside ? 0 : ring ? nearestOnLine(me, ring).away * YARDS_PER_METRE : distanceYards(at, line.at(-1)!);
  return {
    // A green that isn't drawn is only known by where the hole ends, so allow for its size.
    onGreen: ring ? inside : toGreen < 10,
    toGreen,
    toHole: Math.min(toGreen, nearestOnLine(me, line.map(flat.toXY)).away * YARDS_PER_METRE),
    toTee: nearest(tees),
    toOwnTee: nearest(ownTees),
  };
}

/** What has been seen since a hole became the current one. */
export interface Walk {
  roundId: string;
  hole: number;
  lastAt: number;
  /** He has walked off the hole's own tee, which can be right beside the next one. */
  setOff: boolean;
  reachedGreen: boolean;
  /** He chose this hole while standing on the next tee, so leave it alone until he has walked away and come back. */
  chosen: boolean;
  /** His time on the next tee. Kept after he has `left` only while it isn't known which hole he hit from there. */
  visit: { since: number; readings: number; stayed: boolean; closeToHole: boolean; left?: boolean } | null;
}

export const newWalk = (roundId: string, hole: number, chosen = false): Walk => ({
  roundId, hole, lastAt: 0, setOff: false, reachedGreen: false, chosen, visit: null,
});

/** Shots marked from this time on were hit from the next tee. */
export const teeTime = (walk: Walk) => (walk.visit ? walk.visit.since - WOKE_MS : Infinity);

/** Takes in one GPS reading. A weak or repeated one changes nothing. */
export function follow(walk: Walk, fix: GpsFix | null, ground: Ground, round: Round): Walk {
  if (!isAccurate(fix) || fix.at <= walk.lastAt) return walk;
  const { onGreen, toGreen, toHole, toTee, toOwnTee } = lookAround(fix, ground);
  const setOff = walk.setOff || toOwnTee > OFF_TEE_YD;
  const next = { ...walk, lastAt: fix.at, setOff, reachedGreen: walk.reachedGreen || toGreen <= REACHED_GREEN_YD };
  if (onGreen) return { ...next, chosen: false, visit: null };
  if (toTee > OFF_TEE_YD) {
    // Having teed off without answering, he still has to say which hole that was.
    const teedOff = walk.visit?.stayed && toGreen > REACHED_GREEN_YD && markedSince(round, walk.hole, teeTime(walk)).length;
    return { ...next, chosen: false, visit: teedOff ? { ...walk.visit!, left: true } : null };
  }
  if (walk.chosen || (toTee > ON_TEE_YD && !walk.visit)) return next;
  if (toOwnTee < OFF_TEE_YD && (!setOff || toOwnTee < toTee)) return next;
  // Beside the green, he may have chipped from here and putted out since. Anything before then is an earlier visit.
  const slept = walk.visit?.closeToHole && fix.at - walk.lastAt > ASLEEP_MS;
  const seen = (walk.visit?.left || slept ? null : walk.visit) ?? { since: fix.at, readings: 0, stayed: false, closeToHole: false };
  const readings = seen.readings + 1;
  return {
    ...next,
    visit: {
      since: seen.since,
      readings,
      stayed: seen.stayed || (readings >= STAY_READINGS && fix.at - seen.since >= STAY_MS),
      closeToHole: seen.closeToHole || toHole <= CLOSE_TO_HOLE_YD,
    },
  };
}

/** 'go' only when he has clearly finished the hole. On the next tee without that, 'ask'. */
export function verdict(walk: Walk, ground: Ground, round: Round): 'stay' | 'ask' | 'go' {
  if (!walk.visit?.stayed) return 'stay';
  // He hit from there and walked on. Only he knows which hole that was.
  if (walk.visit.left) return 'ask';
  if (scoreOf(round, walk.hole).strokes !== null) return 'go';
  const chipped = () =>
    shotsOn(round, walk.hole).some((s) => isAccurate(s.start) && s.start.at < teeTime(walk) && lookAround(s.start, ground).toGreen <= CHIP_YD);
  return !walk.visit.closeToHole && (walk.reachedGreen || chipped()) ? 'go' : 'ask';
}
