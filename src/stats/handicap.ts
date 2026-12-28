import type { Round, TeeRating } from '../types';
import { finishedRounds, playedHoles } from './stats';

/**
 * A Handicap Index estimate, following the World Handicap System (Rules of Handicapping, 2024).
 * It can differ a little from an official one, because the app can't know:
 * - the daily playing conditions adjustment, taken as zero
 * - the official table for the nine holes not played in a nine-hole round, which isn't published (see expectedNine)
 */

const HOLES_FOR_INDEX = 54;
const MAX_INDEX = 54;
const RECENT = 20;
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** Nearest tenth, with halves going up. The tiny amount undoes floating-point error, and adding 0 turns -0 into 0. */
const tenth = (n: number) => Math.round(n * 10 + 1e-7) / 10 + 0;
const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

/** Rule 5.2: how many of the lowest differentials count, and what is then added. */
function selection(count: number): { use: number; add: number } {
  if (count <= 3) return { use: 1, add: -2 };
  if (count === 4) return { use: 1, add: -1 };
  if (count === 5) return { use: 1, add: 0 };
  if (count === 6) return { use: 2, add: -1 };
  if (count <= 8) return { use: 2, add: 0 };
  if (count <= 11) return { use: 3, add: 0 };
  if (count <= 14) return { use: 4, add: 0 };
  if (count <= 16) return { use: 5, add: 0 };
  if (count <= 18) return { use: 6, add: 0 };
  return { use: count === 19 ? 7 : 8, add: 0 };
}

function indexFrom(differentials: number[]): number {
  const { use, add } = selection(differentials.length);
  const lowest = [...differentials].sort((a, b) => a - b).slice(0, use);
  return Math.min(MAX_INDEX, average(lowest) + add);
}

/**
 * The differential expected over nine holes that weren't played. The governing bodies don't publish their table.
 * This widely used fit matches the USGA's own example: an index of 14.0 turns a nine-hole 7.2 into 15.7.
 */
const expectedNine = (index: number) => 0.52 * index + 1.2;

export type LeftOut = 'no-rating' | 'wrong-rating' | 'missing-scores';

const usable = (tee: TeeRating | null | undefined): tee is TeeRating =>
  !!tee && tee.slope >= 55 && tee.slope <= 155 && tee.rating > 0;

function whyLeftOut(round: Round): LeftOut | null {
  if (!usable(round.tee)) return 'no-rating';
  if (round.holes.length !== (round.tee.nineHoles ? 9 : 18)) return 'wrong-rating';
  return playedHoles(round).length < round.holes.length ? 'missing-scores' : null;
}

/** Handicap strokes received on each hole. Without a full set of hole handicaps, nobody knows where the odd ones fall. */
function strokesReceived(round: Round, tee: TeeRating, index: number): { strokes: Map<number, number>; guessed: boolean } {
  const { holes } = round;
  const par = holes.reduce((sum, h) => sum + h.par, 0);
  const course = Math.round((tee.nineHoles ? tenth(index / 2) : index) * (tee.slope / 113) + tee.rating - par);
  const every = Math.floor(course / holes.length);
  const extra = course - every * holes.length;
  const hardestFirst = holes.filter((h) => h.strokeIndex).sort((a, b) => a.strokeIndex! - b.strokeIndex!);
  const known = new Set(hardestFirst.map((h) => h.strokeIndex)).size === holes.length;
  return {
    // Not knowing, allow the higher limit everywhere, so the handicap is never flattered.
    strokes: new Map((known ? hardestFirst : holes).map((h, i) => [h.number, every + (known ? +(i < extra) : +(extra > 0))])),
    guessed: !known && extra > 0,
  };
}

/** Rule 3.1: one very bad hole counts as a net double bogey at most, or par + 5 before there is an index. */
function adjustedScore(round: Round, tee: TeeRating, index: number | null): { score: number; guessed: boolean } {
  const received = index === null ? null : strokesReceived(round, tee, index);
  let score = 0;
  let guessed = false;
  for (const hole of playedHoles(round)) {
    const limit = hole.par + (received ? 2 + received.strokes.get(hole.number)! : 5);
    score += Math.min(hole.strokes, limit);
    // The guess only matters on a hole that might have gone over the lower limit.
    if (received?.guessed && hole.strokes >= limit) guessed = true;
  }
  return { score, guessed };
}

export interface HandicapRound {
  round: Round;
  /** The score after limiting very bad holes. */
  adjustedScore: number;
  /** How the round compares with the course's difficulty, for 18 holes. Null until there is an index. */
  differential: number | null;
  /** Whether it is one of the lowest that the index is averaged from. */
  counts: boolean;
}

export interface Handicap {
  /** Negative for a "plus" handicap. Null until there are 54 holes. */
  index: number | null;
  /** Holes still to play before there can be an index. */
  holesNeeded: number;
  /** The last 20 rounds that can be used, newest first. */
  rounds: HandicapRound[];
  /** Finished rounds that can't be used, by reason. */
  leftOut: Record<LeftOut, number>;
  /** A nine-hole round is included, so part of its number is an expected score. */
  usesNineHoles: boolean;
  /** Hole handicaps were missing where they could have changed a limit, so the index may be slightly high. */
  guessedLimits: boolean;
}

interface Entry {
  round: Round;
  nine: boolean;
  score: number;
  guessed: boolean;
  /** For the holes played, before rounding. */
  raw: number;
  differential: number | null;
}

/** The first index. Nine-hole rounds need an index to be completed, so this looks for the one that agrees with itself. */
function firstIndex(entries: Entry[]): number {
  const complete = (index: number) => entries.map((e) => e.raw + (e.nine ? expectedNine(index) : 0));
  let index = MAX_INDEX / 2;
  for (let i = 0; i < 60; i++) index = indexFrom(complete(index));
  complete(index).forEach((differential, i) => (entries[i]!.differential = tenth(differential)));
  return tenth(indexFrom(entries.map((e) => e.differential!)));
}

/** Rule 5.8: an index rises slowly once it is 3 above the year's lowest, and never more than 5 above it. */
export function capped(index: number, lowest: number): number {
  const rise = index - lowest;
  return rise <= 3 ? index : lowest + Math.min(5, 3 + (rise - 3) / 2);
}

export function handicap(rounds: Round[]): Handicap {
  const leftOut: Record<LeftOut, number> = { 'no-rating': 0, 'wrong-rating': 0, 'missing-scores': 0 };
  const entries: Entry[] = [];
  const history: { at: number; index: number }[] = [];
  let index: number | null = null;
  let holes = 0;

  for (const round of finishedRounds(rounds).reverse()) {
    const why = whyLeftOut(round);
    if (why) {
      leftOut[why]++;
      continue;
    }
    const tee = round.tee!;
    const { score, guessed } = adjustedScore(round, tee, index);
    const nine = !!tee.nineHoles;
    const entry: Entry = { round, nine, score, guessed, raw: (113 / tee.slope) * (score - tee.rating), differential: null };
    entries.push(entry);
    holes += round.holes.length;
    if (index === null) {
      if (holes >= HOLES_FOR_INDEX) index = firstIndex(entries);
      continue;
    }

    entry.differential = tenth(entry.raw + (nine ? expectedNine(index) : 0));
    const recent = entries.slice(-RECENT);
    // Rule 5.9: a round far better than the index lowers every recent differential.
    const better = tenth(index - entry.differential);
    const cut = better >= 10 ? 2 : better >= 7 ? 1 : 0;
    if (cut) for (const e of recent) e.differential = tenth(e.differential! - cut);

    let next = indexFrom(recent.map((e) => e.differential!));
    if (recent.length === RECENT) {
      // Each index was in force until the next one replaced it.
      const yearAgo = round.startedAt - YEAR_MS;
      const past = history.filter((_, i) => (history[i + 1]?.at ?? Infinity) >= yearAgo).map((h) => h.index);
      if (past.length) next = capped(next, Math.min(...past));
      history.push({ at: round.startedAt, index: tenth(next) });
    }
    index = tenth(next);
  }

  const recent = entries.slice(-RECENT).reverse();
  const counting = new Set(
    index === null
      ? []
      : [...recent].sort((a, b) => a.differential! - b.differential!).slice(0, selection(recent.length).use),
  );
  return {
    index,
    holesNeeded: Math.max(0, HOLES_FOR_INDEX - holes),
    rounds: recent.map((e) => ({
      round: e.round,
      adjustedScore: e.score,
      differential: e.differential,
      counts: counting.has(e),
    })),
    leftOut,
    usesNineHoles: recent.some((e) => e.nine),
    guessedLimits: recent.some((e) => e.guessed),
  };
}

/** "12.4", or "+1.3" for a player better than scratch, as handicaps are written. */
export const formatIndex = (index: number) => (index < 0 ? `+${(-index).toFixed(1)}` : index.toFixed(1));
