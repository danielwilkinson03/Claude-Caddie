// Picks a club from his whole spread of shots instead of only the middle one. It replays his tracked shots from where
// he stands and counts how many would end in water or sand on the map. The numbers inside are only for comparing
// clubs, so the screens show a rate ("about 1 in 5") and never a distance from here.

import { dist, distanceYards, nearestOnLine, pointInRing, projectionAt, YARDS_PER_METRE } from '../course/geo';
import type { Projection, XY } from '../course/geo';
import { hazardsAhead } from '../course/distances';
import type { Hazard } from '../course/distances';
import type { Course, CourseHole, Feature } from '../course/osm';
import type { Club, LatLon } from '../types';
import { bagOf, clubDistance, isPutter, suggestClub } from './clubs';
import type { ClubDistance } from './clubs';
import { aimFor, MIN_PATTERN, NEAR_YD, REACH_YD } from './misses';
import type { Aim, MissPattern, TrackedShot } from './misses';

const YD = 1 / YARDS_PER_METRE;
/** A ball this close to a stream, which the map draws as a bare line, is in it. */
const STREAM_YD = 3;
/** Shots are measured where they stop, so the last part of each was rolling and could have rolled in. */
const ROLL_SHARE = 0.07;
/** Each past shot stands for a small patch around it, so a few yards either way don't decide the advice. */
const PATCH_SHARE = 0.03;
const PATCH_MIN_YD = 4;
/** Rarer than this isn't a normal miss. Water costs more, so it is mentioned sooner. */
const WATER_RATE = 0.12;
const SAND_RATE = 0.2;
/** Another club has to be this much better, in strokes, before it replaces the usual one. */
const BETTER_BY = 0.15;
const WATER_COST = 1.1;
const SAND_COST = 0.5;

type Trouble = 'water' | 'sand';

export interface Risk {
  kind: Trouble;
  /** Share of his shots with the club that would finish there. */
  rate: number;
  where: 'left' | 'right' | 'short' | 'long' | 'ahead';
}

export interface ClubAdvice extends ClubDistance {
  aim: Aim | null;
  /** What a normal miss with this club reaches. Null when nothing, or when it isn't known. */
  risk: Risk | null;
  /** The club his distance alone would give, when its misses find too much trouble. */
  insteadOf: { club: Club; risk: Risk } | null;
  /** Full shots with the usual club, when there are too few of them to check for trouble. */
  tooFewShots: number | null;
  /** With too few shots, water drawn on the map that the club could reach. */
  inRange: Hazard | null;
}

interface Shape {
  rings: XY[][];
  /** Square metres of each ring. */
  areas: number[];
  box: [number, number, number, number];
}

/** What is under any point of one hole. */
export interface Terrain {
  flat: Projection;
  at: (p: XY) => Trouble | null;
}

const boxOf = (points: XY[]): Shape['box'] => [
  Math.min(...points.map((p) => p.x)), Math.min(...points.map((p) => p.y)),
  Math.max(...points.map((p) => p.x)), Math.max(...points.map((p) => p.y)),
];

function areaOf(ring: XY[]): number {
  let twice = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) twice += (ring[j]!.x - ring[0]!.x) * (ring[i]!.y - ring[0]!.y) - (ring[i]!.x - ring[0]!.x) * (ring[j]!.y - ring[0]!.y);
  return Math.abs(twice / 2);
}

/** Reads the hazards around one hole. Further away than any shot on it could go is left out. */
export function terrainOf(course: Course, hole: CourseHole): Terrain | null {
  if (!hole.line) return null;
  const flat = projectionAt(hole.line[0]!);
  const [x1, y1, x2, y2] = boxOf(hole.line.map(flat.toXY));
  const REACH_M = 300;
  const near = ([a, b, c, d]: Shape['box']) => a < x2 + REACH_M && c > x1 - REACH_M && b < y2 + REACH_M && d > y1 - REACH_M;
  const shapes = (test: (f: Feature) => boolean, part: 'rings' | 'lines'): Shape[] =>
    course.features
      .filter((f) => test(f) && f[part].length)
      .map((f) => f[part].map((r) => r.map(flat.toXY)))
      .map((rings) => ({ rings, areas: rings.map(areaOf), box: boxOf(rings.flat()) }))
      .filter((s) => near(s.box));
  const sand = shapes((f) => f.kind === 'bunker', 'rings');
  const streams = shapes((f) => f.kind === 'water', 'lines');
  const land = shapes((f) => f.kind === 'green' || f.kind === 'fairway' || f.kind === 'tee', 'rings');
  const water = shapes((f) => f.kind === 'water', 'rings');
  const by = (p: XY, s: Shape, m = 0) => p.x >= s.box[0] - m && p.y >= s.box[1] - m && p.x <= s.box[2] + m && p.y <= s.box[3] + m;
  /** Size of the smallest area of a kind around a point, or infinity when it is in none. */
  const around = (p: XY, all: Shape[]) =>
    Math.min(Infinity, ...all.filter((s) => by(p, s)).flatMap((s) => s.areas.filter((_, i) => pointInRing(p, s.rings[i]!))));
  const wet = STREAM_YD * YD;
  return {
    flat,
    at: (p) => {
      if (around(p, sand) < Infinity) return 'sand';
      if (streams.some((s) => by(p, s, wet) && s.rings.some((l) => nearestOnLine(p, l).away <= wet))) return 'water';
      // The map draws a lake right round an island green, and a fairway right round a pond, so the smaller one is on top.
      return around(p, water) < around(p, land) ? 'water' : null;
    },
  };
}

/** Very roughly how many strokes are left from a distance. Only for weighing one club against another. */
const STROKES_LEFT: [number, number][] = [
  [0, 1.7], [10, 2.1], [20, 2.6], [50, 2.9], [100, 3.1], [150, 3.35], [200, 3.65], [250, 3.95], [300, 4.2], [400, 4.7], [700, 6.2],
];
function strokesLeft(yards: number): number {
  const i = STROKES_LEFT.findIndex(([d]) => d >= yards);
  if (i <= 0) return i < 0 ? 6.2 : 1.7;
  const [[a, from], [b, to]] = [STROKES_LEFT[i - 1]!, STROKES_LEFT[i]!];
  return from + ((to - from) * (yards - a)) / (b - a);
}

const PATCH: XY[] = [{ x: 0, y: 0 }, ...Array.from({ length: 8 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 4), y: Math.sin((i * Math.PI) / 4) }))];

interface Replay {
  risk: Risk | null;
  /** Every shot that finds water or sand, however rare. */
  troubled: number;
  cost: number;
}

/** Plays his past shots with a club again from `from` towards `aim`. `carry` is how far shots go today against usual. */
export function replay(shots: TrackedShot[], from: LatLon, aim: Aim, terrain: Terrain, green: LatLon | null, carry = 1): Replay {
  const me = terrain.flat.toXY(from);
  const to = terrain.flat.toXY(aim.at);
  const goal = aim.kind !== 'spot' && green ? terrain.flat.toXY(green) : to;
  const long = dist(me, to);
  const [ux, uy] = [(to.x - me.x) / long, (to.y - me.y) / long];
  const found: Record<Trouble, { along: number; side: number }[]> = { water: [], sand: [] };
  let cost = 0;
  for (const shot of shots) {
    const patch = Math.max(PATCH_MIN_YD, shot.along * PATCH_SHARE);
    for (const nudge of PATCH) {
      const along = shot.along * carry + nudge.y * patch;
      const side = shot.side * carry + nudge.x * patch;
      const spotAt = (share: number): XY => ({
        x: me.x + (ux * along + uy * side) * share * YD,
        y: me.y + (uy * along - ux * side) * share * YD,
      });
      let hit: Trouble | null = null;
      const steps = Math.max(1, Math.ceil((along * ROLL_SHARE) / 3));
      for (let i = 0; i <= steps && !hit; i++) hit = terrain.at(spotAt(1 - ROLL_SHARE + (ROLL_SHARE * i) / steps));
      if (hit) found[hit].push({ along, side });
      const left = dist(spotAt(1), goal) * YARDS_PER_METRE;
      cost += (aim.kind === 'spot' ? left * 0.008 : strokesLeft(left)) + (hit === 'water' ? WATER_COST : hit ? SAND_COST : 0);
    }
  }
  const all = shots.length * PATCH.length;
  const rate = (kind: Trouble) => found[kind].length / all;
  const kind = rate('water') >= WATER_RATE ? 'water' : rate('sand') >= SAND_RATE ? 'sand' : null;
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const whereIs = (kind: Trouble): Risk['where'] => {
    const side = mean(found[kind].map((f) => f.side));
    if (Math.abs(side) > aim.yards * 0.04) return side < 0 ? 'left' : 'right';
    if (aim.kind === 'line') return 'ahead';
    return mean(found[kind].map((f) => f.along)) < aim.yards ? 'short' : 'long';
  };
  return { risk: kind && { kind, rate: rate(kind), where: whereIs(kind) }, troubled: rate('water') + rate('sand'), cost: cost / all };
}

export interface Situation {
  from: LatLon;
  hole: CourseHole;
  course: Course;
  terrain: Terrain;
  green: LatLon | null;
  /** Spots from his plan. The next one still ahead is the target. */
  spots: LatLon[];
  /** The one place being asked about, however close it is. */
  target?: LatLon;
  /** How far a shot at this place goes against usual: less than 1 into the wind or uphill. */
  carryTo?: (at: LatLon, yards: number) => number;
}

/** Whether the map has water either side of the line, around where a shot of this length comes down. */
function waterWhereItLands(s: Situation, aim: Aim, reach: number): { left: boolean; right: boolean } {
  const me = s.terrain.flat.toXY(s.from);
  const to = s.terrain.flat.toXY(aim.at);
  const long = dist(me, to);
  const [ux, uy] = [(to.x - me.x) / long, (to.y - me.y) / long];
  const wet = (sign: 1 | -1) => {
    for (let along = reach * 0.85; along <= reach * 1.1; along += 3)
      for (let side = 0; side <= reach * 0.2; side += 3)
        if (s.terrain.at({ x: me.x + (ux * along + uy * side * sign) * YD, y: me.y + (uy * along - ux * side * sign) * YD }) === 'water') return true;
    return false;
  };
  return { left: wet(-1), right: wet(1) };
}

/** The club to hit from here, and what its normal misses reach. Null when no club has a known distance. */
export function adviseClub(s: Situation, clubs: Club[], lengths: Map<string, number[]>, patterns: Map<string, MissPattern>): ClubAdvice | null {
  const known = bagOf(clubs).filter((c) => !isPutter(c)).flatMap((c) => clubDistance(c, lengths) ?? []);
  if (!known.length) return null;
  const carryTo = (a: Aim) => s.carryTo?.(a.at, a.yards) ?? 1;
  const aimWith = (yards: number): { aim: Aim; carry: number } | null => {
    const fixed: Aim | null = s.target ? { at: s.target, yards: distanceYards(s.from, s.target), kind: 'spot' } : null;
    const first = fixed ?? aimFor(s.from, s.hole, s.green, s.spots, yards);
    if (!first) return null;
    const carry = carryTo(first);
    // Wind and hills change how far the club goes, and so what it can reach.
    const aim = fixed || carry === 1 ? first : (aimFor(s.from, s.hole, s.green, s.spots, yards * carry) ?? first);
    return { aim, carry };
  };
  const longest = Math.max(...known.map((k) => k.yards));
  const far = aimWith(longest);
  const aim = far?.aim ?? null;
  const carry = far?.carry ?? 1;
  // With the green out of reach the usual advice is the longest club.
  const plain = suggestClub(aim && aim.kind !== 'line' ? aim.yards / carry : longest, clubs, lengths)!;
  const advice: ClubAdvice = { ...plain, aim, risk: null, insteadOf: null, tooFewShots: null, inRange: null };
  // An easy swing with his shortest club isn't like any of his full shots.
  if (!aim || aim.yards < NEAR_YD || aim.yards / carry < plain.yards - REACH_YD) return advice;

  const full = (club: Club) => (patterns.get(club.id)?.shots ?? []).filter((shot) => shot.full);
  const play = (k: ClubDistance) => {
    const shots = full(k.club);
    const at = aim.kind === 'line' ? aimWith(k.yards) : { aim, carry };
    return shots.length >= MIN_PATTERN && at ? { known: k, aim: at.aim, ...replay(shots, s.from, at.aim, s.terrain, s.green, at.carry) } : null;
  };
  const usual = play(plain);
  if (!usual) {
    const reach = plain.yards * carry;
    const lands = waterWhereItLands(s, aim, reach);
    const inRange = hazardsAhead(s.from, s.hole, s.course.features).find((h) => {
      if (h.kind !== 'water' || h.reach > reach * 1.1) return false;
      if (h.reach >= reach * 0.85) return true;
      // Without a far edge on the map, only water drawn where the ball comes down counts.
      return h.carry !== null ? h.carry >= reach * 0.85 : h.side !== 'across' && lands[h.side];
    }) ?? null;
    return { ...advice, tooFewShots: full(plain.club).length, inRange };
  }
  if (!usual.risk) return advice;
  const better = known
    .filter((k) => k.club.id !== plain.club.id)
    .flatMap((k) => play(k) ?? [])
    .filter((p) => p.cost <= usual.cost - BETTER_BY && p.troubled < usual.troubled)
    .sort((a, b) => a.cost - b.cost)[0];
  if (!better) return { ...advice, risk: usual.risk };
  return { ...advice, ...better.known, aim: better.aim, risk: better.risk, insteadOf: { club: plain.club, risk: usual.risk } };
}

export function describeRate(rate: number): string {
  if (rate >= 0.75) return 'Most';
  return rate >= 0.4 ? 'About half' : `About 1 in ${Math.round(1 / rate)}`;
}

const describeRisk = (club: Club, r: Risk) => `${describeRate(r.rate)} of your ${club.name} shots reach ${r.kind} ${r.where}.`;

/** One short line for the hole screen. Null when there is nothing worth his attention. */
export function describeAdvice(a: ClubAdvice): string | null {
  if (a.insteadOf) return describeRisk(a.insteadOf.club, a.insteadOf.risk);
  if (a.risk) return describeRisk(a.club, a.risk);
  if (!a.inRange) return null;
  const { side, reach, carry } = a.inRange;
  return `Water ${side} is in range, ${carry === null ? `from ${reach} yd` : `${reach} to ${carry} yd`}.`;
}

/** For the preview, where there is room to say what couldn't be checked. */
export const describeUnchecked = (a: ClubAdvice) =>
  a.tooFewShots === null ? null : `Misses not checked: ${a.tooFewShots} of the ${MIN_PATTERN} tracked shots needed with ${a.club.name}.`;
