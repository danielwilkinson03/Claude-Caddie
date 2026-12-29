import { countedScore } from '../round/round';
import type { FirstPutt, GamePart, Round } from '../types';
import { puttsFrom, strokesFrom, usualSplit } from './baseline';
import { spotsOn, type FindPlace } from './places';
import { playedHoles, type PlayedHole } from './stats';

/**
 * Where his strokes go, against published tour averages. Each shot is worth the average strokes left before it, less
 * the average left after it, less the one he took. It is an estimate. A hole counts only when every shot on it is
 * known, because leaving out only the shots that weren't marked would tilt the answer.
 */

export const GAME_PARTS: Record<GamePart, string> = {
  driving: 'Driving',
  approach: 'Approach shots',
  shortGame: 'Short game',
  putting: 'Putting',
};
const PARTS = Object.keys(GAME_PARTS) as GamePart[];

/** Fewer holes than this, and one bad hole would decide the answer. */
export const HOLES_NEEDED = 18;
/** The research counts everything inside this as short game. */
const SHORT_GAME_YARDS = 100;
/** Strokes per 18 holes. A smaller difference from the usual says nothing. */
const STANDS_OUT = 0.5;

const FEET: Record<FirstPutt, number> = { under5: 3, '5to10': 7.5, '10to20': 15, '20to40': 29, over40: 50 };

export type NotCounted = 'no-putts' | 'no-first-putt' | 'shots-missing' | 'no-green' | 'no-position';

interface HoleSplit {
  /** Strokes lost to the average. Null when the first putt's length wasn't recorded, which leaves only the drive known. */
  lost: Record<GamePart, number> | null;
  driving: number;
  /** Everything but the drive and penalties. */
  rest: number;
  penalties: number;
  tapped: boolean;
}

export function splitHole(round: Round, hole: PlayedHole, findPlace: FindPlace): HoleSplit | NotCounted {
  const { putts, penalties, firstPutt } = hole.score;
  if (putts === null) return 'no-putts';
  if (countedScore(round, hole.number) !== hole.strokes) return 'shots-missing';
  const spots = spotsOn(round, hole.number, findPlace(round, hole.number));
  if (typeof spots === 'string') return spots;

  const left = spots.map((s) => strokesFrom(s.yards, s.lie));
  const onGreen = putts === 0 ? 0 : firstPutt ? puttsFrom(FEET[firstPutt]) : null;
  const lost = { driving: 0, approach: 0, shortGame: 0, putting: onGreen === null ? 0 : putts - onGreen };
  spots.forEach((spot, i) => {
    const after = left[i + 1] ?? onGreen;
    if (after === null) return;
    const part = spot.lie === 'tee' && hole.par >= 4 ? 'driving' : spot.yards < SHORT_GAME_YARDS ? 'shortGame' : 'approach';
    lost[part] += 1 + after - left[i]!;
  });
  // He drove the green, and without the putt's length even the drive's result is unknown.
  if (hole.par >= 4 && spots.at(-1)?.lie === 'tee' && onGreen === null) return 'no-first-putt';
  return {
    lost: onGreen === null ? null : lost,
    driving: lost.driving,
    rest: hole.strokes - penalties - left[0]! - lost.driving,
    penalties,
    tapped: spots.some((s) => s.tapped),
  };
}

export interface StrokesGained {
  holesPlayed: number;
  holesCounted: number;
  /** Counted holes that use a spot he showed on the map. */
  holesWithTappedSpots: number;
  notCounted: Record<NotCounted, number>;
  holesWithEverything: number;
  /** Usable holes that only lack the first putt's length. */
  holesMissingFirstPutt: number;
  /**
   * Strokes lost per 18 holes to a tour average. Negative is better than tour. `parts` needs enough holes with the
   * first putt's length. Until then `simple` gives the drive and everything after it, once there are enough of those.
   */
  parts: { part: GamePart; lost: number; usual: number }[] | null;
  simple: { driving: number; afterTheDrive: number } | null;
  penalties: number | null;
  /** Where he loses the most, and where he loses more than golfers with the same total. */
  biggest: GamePart | null;
  standsOut: GamePart | null;
}

const onePlace = (n: number) => Math.round(n * 10) / 10 + 0;

export function strokesGained(rounds: Round[], findPlace: FindPlace): StrokesGained {
  const notCounted: StrokesGained['notCounted'] = { 'no-putts': 0, 'no-first-putt': 0, 'shots-missing': 0, 'no-green': 0, 'no-position': 0 };
  const all: HoleSplit[] = [];
  let holesPlayed = 0;
  for (const round of rounds)
    for (const hole of playedHoles(round)) {
      holesPlayed++;
      const split = splitHole(round, hole, findPlace);
      if (typeof split === 'string') notCounted[split]++;
      else all.push(split);
    }
  const full = all.filter((h) => h.lost !== null);
  const enough = full.length >= HOLES_NEEDED;
  const used = enough ? full : all;
  const per18 = (of: (h: HoleSplit) => number) => (used.reduce((sum, h) => sum + of(h), 0) / used.length) * 18;
  const result: StrokesGained = {
    holesPlayed,
    holesCounted: used.length,
    holesWithTappedSpots: used.filter((h) => h.tapped).length,
    notCounted,
    holesWithEverything: full.length,
    holesMissingFirstPutt: all.length - full.length + notCounted['no-first-putt'],
    parts: null,
    simple: null,
    penalties: null,
    biggest: null,
    standsOut: null,
  };
  if (used.length < HOLES_NEEDED) return result;
  result.penalties = onePlace(per18((h) => h.penalties));
  if (!enough) {
    result.simple = { driving: onePlace(per18((h) => h.driving)), afterTheDrive: onePlace(per18((h) => h.rest)) };
    return result;
  }
  const usual = usualSplit(per18((h) => h.driving + h.rest));
  const parts = PARTS.map((part) => ({
    part,
    lost: onePlace(per18((h) => h.lost![part])),
    usual: onePlace(usual[part]),
  }));
  const worst = parts.reduce((a, b) => (b.lost > a.lost ? b : a));
  const over = parts.reduce((a, b) => (b.lost - b.usual > a.lost - a.usual ? b : a));
  result.parts = parts;
  result.biggest = worst.lost > 0 ? worst.part : null;
  result.standsOut = over.lost - over.usual >= STANDS_OUT ? over.part : null;
  return result;
}
