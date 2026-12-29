import { bagOf, isPutter, lengthsByClub, MIN_SHOTS } from '../clubs/clubs';
import type { Club, HoleScore, Round } from '../types';

/** Every statistic in the app, with no screen code. The Stats screen and Claude (src/claude/gameData.ts) both use it. */

export interface PlayedHole {
  number: number;
  par: number;
  strokes: number;
  score: HoleScore;
}

export function playedHoles(round: Round): PlayedHole[] {
  return round.holes.flatMap((hole) => {
    const score = round.scores[hole.number];
    return score && score.strokes !== null
      ? [{ number: hole.number, par: hole.par, strokes: score.strokes, score }]
      : [];
  });
}

/** Finished rounds with at least one score, newest first. */
export const finishedRounds = (rounds: Round[]) =>
  rounds
    .filter((r) => r.finishedAt !== null && playedHoles(r).length > 0)
    .sort((a, b) => b.startedAt - a.startedAt);

/** Reached the green with two putts left for par. Null when putts weren't recorded. */
export function greenInRegulation(hole: PlayedHole): boolean | null {
  return hole.score.putts === null ? null : hole.strokes - hole.score.putts <= hole.par - 2;
}

const twoPlaces = (n: number) => Math.round(n * 100) / 100;
const onePlace = (n: number) => Math.round(n * 10) / 10;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const mean = (values: number[]) => (values.length ? twoPlaces(sum(values) / values.length) : null);
const per18 = (values: number[]) => (values.length ? onePlace((sum(values) / values.length) * 18) : null);

/** Anything that wasn't recorded is null or left out of the count, never treated as zero. */
export function scoring(holes: PlayedHole[]) {
  const withPutts = holes.filter((h) => h.score.putts !== null);
  // A par 3 has no fairway, even if one was recorded before its par was corrected.
  const fairways = holes.flatMap((h) => (h.par >= 4 && h.score.fairway ? [h.score.fairway] : []));
  const overPar = (list: PlayedHole[]) => list.map((h) => h.strokes - h.par);
  const putts = withPutts.map((h) => h.score.putts ?? 0);
  const penalties = holes.map((h) => h.score.penalties);
  return {
    holesScored: holes.length,
    averageToParPerHole: mean(overPar(holes)),
    averageToParPer18Holes: per18(overPar(holes)),
    averageToParOnPar3s: mean(overPar(holes.filter((h) => h.par === 3))),
    averageToParOnPar4s: mean(overPar(holes.filter((h) => h.par === 4))),
    averageToParOnPar5s: mean(overPar(holes.filter((h) => h.par === 5))),
    birdiesOrBetter: holes.filter((h) => h.strokes < h.par).length,
    pars: holes.filter((h) => h.strokes === h.par).length,
    bogeys: holes.filter((h) => h.strokes === h.par + 1).length,
    doublesOrWorse: holes.filter((h) => h.strokes >= h.par + 2).length,
    penalties: sum(penalties),
    penaltiesPer18Holes: per18(penalties),
    fairwaysRecorded: fairways.length,
    fairwaysHit: fairways.filter((f) => f === 'hit').length,
    fairwaysMissedLeft: fairways.filter((f) => f === 'left').length,
    fairwaysMissedRight: fairways.filter((f) => f === 'right').length,
    holesWithPuttsRecorded: withPutts.length,
    averagePuttsPerHole: mean(putts),
    puttsPer18Holes: per18(putts),
    threePuttsOrWorse: putts.filter((n) => n >= 3).length,
    greensInRegulation: withPutts.filter((h) => greenInRegulation(h)).length,
  };
}

export const scoringOf = (rounds: Round[]) => scoring(rounds.flatMap(playedHoles));

/** A shorter round would swing too much once scaled up to 18 holes. */
const MIN_HOLES = 9;
const TREND_ROUNDS = 5;

/** Finished rounds long enough to compare with each other, newest first. */
export const comparableRounds = (rounds: Round[]) =>
  finishedRounds(rounds).filter((r) => playedHoles(r).length >= MIN_HOLES);

export const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : null);

const overParPer18 = (round: Round) => scoringOf([round]).averageToParPer18Holes ?? 0;

/** The headline numbers for a set of rounds. The average leaves out rounds under nine holes. */
export function overview(rounds: Round[]) {
  const full = finishedRounds(rounds).filter((r) => r.holes.length === 18 && playedHoles(r).length === 18);
  return {
    rounds: rounds.length,
    averageToParPer18Holes: scoringOf(comparableRounds(rounds)).averageToParPer18Holes,
    best18: full.length ? Math.min(...full.map((r) => sum(playedHoles(r).map((h) => h.strokes)))) : null,
  };
}

/** Fewest over par first, scaled to 18 holes. Rounds too short to compare come last, newest first. */
export function bestFirst(rounds: Round[]): Round[] {
  const comparable = comparableRounds(rounds).sort((a, b) => overParPer18(a) - overParPer18(b));
  const rest = rounds.filter((r) => !comparable.includes(r)).sort((a, b) => b.startedAt - a.startedAt);
  return [...comparable, ...rest];
}

export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** One decimal and a sign, such as "+4.2" or "E". */
export const signed = (n: number) => (n === 0 ? 'E' : `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}`);

function trendNumbers(rounds: Round[]) {
  const s = scoringOf(rounds);
  return {
    toParPer18Holes: s.averageToParPer18Holes,
    fairwaysHitPercent: percent(s.fairwaysHit, s.fairwaysRecorded),
    greensInRegulationPercent: percent(s.greensInRegulation, s.holesWithPuttsRecorded),
    puttsPer18Holes: s.puttsPer18Holes,
    penaltiesPer18Holes: s.penaltiesPer18Holes,
  };
}

/** The last five rounds beside the five before them, or how many more rounds that needs. */
export function trend(rounds: Round[]) {
  const comparable = comparableRounds(rounds);
  const roundsNeeded = Math.max(0, TREND_ROUNDS * 2 - comparable.length);
  if (roundsNeeded) return { roundsNeeded };
  return {
    roundsNeeded,
    lastFive: trendNumbers(comparable.slice(0, TREND_ROUNDS)),
    fiveBefore: trendNumbers(comparable.slice(TREND_ROUNDS, TREND_ROUNDS * 2)),
  };
}

function quantile(sorted: number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return Math.round(sorted[low]! + (sorted[high]! - sorted[low]!) * (at - low));
}

export interface ClubSpread {
  club: Club;
  shots: number;
  /** Too few shots, and one odd shot would swing the numbers too much. */
  enough: boolean;
  /** The middle shot, and the range holding the middle half of them. Null without a measured shot. */
  yards: { median: number; from: number; to: number } | null;
}

/** Measured lengths for each club in the bag, start to finish, so they include roll. Mishits don't count. */
export function clubSpreads(clubs: Club[], rounds: Round[]): ClubSpread[] {
  const measured = lengthsByClub(rounds);
  return bagOf(clubs)
    .filter((club) => !isPutter(club))
    .map((club) => {
      const lengths = [...(measured.get(club.id) ?? [])].sort((a, b) => a - b);
      return {
        club,
        shots: lengths.length,
        enough: lengths.length >= MIN_SHOTS,
        yards: lengths.length
          ? { median: quantile(lengths, 0.5), from: quantile(lengths, 0.25), to: quantile(lengths, 0.75) }
          : null,
      };
    });
}
