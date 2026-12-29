import { describe, expect, it } from 'vitest';
import type { Goal } from '../types';
import { DAY, fakeRound } from './fakeRounds';
import { firstTarget, focusProgress, goalName, goalProgress } from './goal';

const goal = (change: Partial<Goal> = {}): Goal => ({ id: 'current', kind: 'score', target: 89, focus: null, setAt: 0, ...change });
const played = (overs: number[], options = {}) => overs.map((over, day) => fakeRound(over, { day, ...options }));
const dayOf = (day: number) => 1_700_000_000_000 + day * DAY;

describe('the goal', () => {
  it('is named the way golfers say it', () => {
    expect(goalName(goal())).toBe('Break 90');
    expect(goalName(goal({ kind: 'handicap', target: 15 }))).toBe('Handicap of 15.0');
  });
  it('counts only full rounds of 18', () => {
    expect(goalProgress(goal(), played([5], { count: 9 }))).toMatchObject({ rounds: 0, best: null, reached: false });
    const short = fakeRound(0);
    short.holes = short.holes.map((h) => ({ ...h, par: 3 }));
    expect(goalProgress(goal(), [short])).toMatchObject({ rounds: 0, reached: false });
  });
  it('breaking 90 means 89, not 90', () => {
    expect(goalProgress(goal(), played([18]))).toMatchObject({ best: 90, reached: false });
    expect(goalProgress(goal(), played([17, 20, 20, 20, 20, 16]))).toMatchObject({ best: 88, reached: true, lastFive: 5, reachedInLastFive: 1 });
  });
  it('compares a handicap goal with the estimate', () => {
    expect(goalProgress(goal({ kind: 'handicap', target: 10 }), [])).toEqual({ kind: 'handicap', index: null, reached: false });
    expect(goalProgress(goal({ kind: 'handicap', target: 10 }), played([10, 10, 10, 10, 10]))).toMatchObject({ index: 10, reached: true });
  });
  it('suggests the next round number down', () => {
    expect(firstTarget('score', [])).toBe(99);
    expect(firstTarget('score', played([20]))).toBe(89);
    expect(firstTarget('score', played([18]))).toBe(84);
    expect(firstTarget('handicap', played([10, 10, 10, 10, 10]))).toBe(8);
  });
});

describe('the focus', () => {
  const putting = (before: number[], since: number[]) =>
    [...before, ...since].map((putts, day) => {
      const round = fakeRound(10, { day });
      // The first few holes take an extra putt, for a total of that many.
      round.holes.forEach((h, i) => (round.scores[h.number]!.putts = i < putts - 18 ? 2 : 1));
      return round;
    });
  it('says how many more rounds it needs', () => {
    expect(focusProgress('putting', 0, [])).toEqual({ roundsNeeded: 10, change: null });
    expect(focusProgress('putting', dayOf(5), putting([36, 35, 36, 34, 35], [30]))).toEqual({ roundsNeeded: 4, change: null });
    // Chosen before any round: the first five become the starting point.
    expect(focusProgress('putting', 0, putting([], [36, 35, 36, 34, 35, 30]))).toEqual({ roundsNeeded: 4, change: null });
  });
  it('calls a clear drop in putts better, and a rise worse', () => {
    const high = [36, 35, 36, 34, 35];
    const low = [31, 30, 32, 31, 30];
    expect(focusProgress('putting', dayOf(5), putting(high, low)).change).toMatchObject({ before: 35.2, since: 30.8, verdict: 'better' });
    expect(focusProgress('putting', dayOf(5), putting(low, high)).change).toMatchObject({ verdict: 'worse' });
  });
  it("doesn't call ordinary ups and downs a change", () => {
    expect(focusProgress('putting', dayOf(5), putting([36, 30, 35, 31, 34], [35, 30, 33, 34, 29])).change).toMatchObject({ verdict: 'unclear' });
  });
  it('skips rounds where it was not recorded', () => {
    expect(focusProgress('driving', dayOf(5), played(Array<number>(12).fill(10)))).toEqual({ roundsNeeded: 10, change: null });
    expect(focusProgress('driving', dayOf(5), played(Array<number>(12).fill(10), { fairway: 'hit' })).change).toMatchObject({ before: 100, since: 100, verdict: 'unclear' });
  });
  it('judges the short game by one-putts after a missed green', () => {
    const rounds = played(Array<number>(10).fill(18), { putts: 1 });
    // Bogey with one putt is a missed green and one putt.
    expect(focusProgress('shortGame', dayOf(5), rounds).change).toMatchObject({ before: 100 });
  });
});
