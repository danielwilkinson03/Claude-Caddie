import type { GamePart, Goal, Round } from '../types';
import { formatIndex, handicap } from './handicap';
import { comparableRounds, finishedRounds, greenInRegulation, playedHoles } from './stats';

/** How he is doing against his goal, and whether the part he is working on is getting better. */

export const GOAL_ID = 'current';

/** A target score of 89 is said the way golfers say it. */
export const goalName = (goal: Pick<Goal, 'kind' | 'target'>) =>
  goal.kind === 'score' ? `Break ${goal.target + 1}` : `Handicap of ${formatIndex(goal.target)}`;

/** Below this, 18 holes is a short course, where a low score means something else. */
const FULL_COURSE_PAR = 66;

const full18 = (rounds: Round[]) =>
  finishedRounds(rounds)
    .map((round) => ({ round, holes: playedHoles(round) }))
    .filter(({ holes }) => holes.length === 18 && holes.reduce((sum, h) => sum + h.par, 0) >= FULL_COURSE_PAR)
    .map(({ round, holes }) => ({ at: round.startedAt, strokes: holes.reduce((sum, h) => sum + h.strokes, 0) }));

export type GoalProgress =
  | { kind: 'handicap'; index: number | null; reached: boolean }
  | { kind: 'score'; rounds: number; best: number | null; lastFive: number; reachedInLastFive: number; reached: boolean };

export function goalProgress(goal: Goal, rounds: Round[]): GoalProgress {
  if (goal.kind === 'handicap') {
    const { index } = handicap(rounds);
    return { kind: 'handicap', index, reached: index !== null && index <= goal.target };
  }
  const scores = full18(rounds).map((r) => r.strokes);
  const recent = scores.slice(0, 5);
  const best = scores.length ? Math.min(...scores) : null;
  return {
    kind: 'score',
    rounds: scores.length,
    best,
    lastFive: recent.length,
    reachedInLastFive: recent.filter((s) => s <= goal.target).length,
    reached: best !== null && best <= goal.target,
  };
}

/** Best guess at a goal to start from: the next round number below his recent scores. */
export function firstTarget(kind: Goal['kind'], rounds: Round[]): number {
  if (kind === 'handicap') return Math.max(0, Math.ceil(handicap(rounds).index ?? 21) - 2);
  const recent = full18(rounds).slice(0, 5).map((r) => r.strokes);
  if (!recent.length) return 99;
  const average = recent.reduce((a, b) => a + b, 0) / recent.length;
  return Math.max(69, Math.ceil(average / 5) * 5 - 6);
}

interface Measure {
  name: string;
  percent: boolean;
  lowerIsBetter?: boolean;
  /** One round's number, or null when too little was recorded in it. */
  of: (round: Round) => number | null;
}

const share = (hits: boolean[], needed: number) =>
  hits.length < needed ? null : (hits.filter(Boolean).length / hits.length) * 100;

/** Simple scorecard numbers, so progress shows even in rounds where few shots were marked. */
export const MEASURES: Record<GamePart, Measure> = {
  driving: {
    name: 'Fairways hit',
    percent: true,
    of: (round) =>
      share(playedHoles(round).flatMap((h) => (h.par >= 4 && h.score.fairway ? [h.score.fairway === 'hit'] : [])), 5),
  },
  approach: {
    name: 'Greens hit',
    percent: true,
    of: (round) => share(playedHoles(round).flatMap((h) => greenInRegulation(h) ?? []), 9),
  },
  shortGame: {
    name: 'One putt or none after missing a green',
    percent: true,
    of: (round) =>
      share(playedHoles(round).flatMap((h) => (greenInRegulation(h) === false ? [h.score.putts! <= 1] : [])), 5),
  },
  putting: {
    name: 'Putts per 18 holes',
    percent: false,
    lowerIsBetter: true,
    of: (round) => {
      const putts = playedHoles(round).flatMap((h) => h.score.putts ?? []);
      return putts.length < 9 ? null : (putts.reduce((a, b) => a + b, 0) / putts.length) * 18;
    },
  },
};

const ENOUGH = 5;
const MOST = 10;

export type FocusProgress =
  | { roundsNeeded: number; change: null }
  | { roundsNeeded: 0; change: { before: number; since: number; verdict: 'better' | 'worse' | 'unclear' } };

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const spread = (values: number[]) =>
  values.reduce((sum, v) => sum + (v - mean(values)) ** 2, 0) / (values.length - 1) / values.length;

/** The rounds since he chose the focus, beside the ones before it. */
export function focusProgress(focus: GamePart, setAt: number, rounds: Round[]): FocusProgress {
  const { of, lowerIsBetter } = MEASURES[focus];
  const all = comparableRounds(rounds)
    .reverse()
    .flatMap((round) => {
      const value = of(round);
      return value === null ? [] : [{ at: round.startedAt, value }];
    });
  // With too few rounds from before, his first ones after it become the starting point.
  const start = Math.max(ENOUGH, all.filter((r) => r.at < setAt).length);
  const before = all.slice(Math.max(0, start - MOST), start).map((r) => r.value);
  const since = all.slice(start).slice(-MOST).map((r) => r.value);
  const roundsNeeded = Math.max(0, ENOUGH - before.length) + Math.max(0, ENOUGH - since.length);
  if (roundsNeeded) return { roundsNeeded, change: null };
  const gain = (mean(since) - mean(before)) * (lowerIsBetter ? -1 : 1);
  // Rounds vary a lot. Twice the standard error keeps ordinary luck from being called a change.
  const luck = 2 * Math.sqrt(spread(before) + spread(since));
  return {
    roundsNeeded: 0,
    change: {
      before: mean(before),
      since: mean(since),
      verdict: Math.abs(gain) <= luck ? 'unclear' : gain > 0 ? 'better' : 'worse',
    },
  };
}
