import { describe, expect, it } from 'vitest';
import type { Round } from '../types';
import { EVEN_TEE, fakeRound } from './fakeRounds';
import { capped, formatIndex, handicap } from './handicap';

const play = (overs: number[], options = {}) => overs.map((over, day) => fakeRound(over, { day, ...options }));
const indexOf = (overs: number[]) => handicap(play(overs)).index;

describe('too few rounds', () => {
  it('has no handicap before 54 holes and says how many are left', () => {
    expect(handicap([])).toMatchObject({ index: null, holesNeeded: 54, rounds: [] });
    expect(handicap(play([10, 12]))).toMatchObject({ index: null, holesNeeded: 18 });
    expect(handicap(play([10, 12])).rounds.every((r) => r.differential === null && !r.counts)).toBe(true);
  });
});

describe('Rule 5.2, which rounds count', () => {
  it.each([
    [3, 1, -2], [4, 1, -1], [5, 1, 0], [6, 2, -1], [7, 2, 0], [8, 2, 0], [9, 3, 0], [11, 3, 0], [12, 4, 0], [14, 4, 0],
    [15, 5, 0], [16, 5, 0], [17, 6, 0], [18, 6, 0], [19, 7, 0], [20, 8, 0],
  ])('with %i rounds, averages the lowest %i and adds %i', (count, use, add) => {
    const overs = Array.from({ length: count }, () => 10);
    const result = handicap(play(overs));
    expect(result.index).toBe(10 + add);
    expect(result.rounds.filter((r) => r.counts)).toHaveLength(use);
  });
  it('averages the lowest ones', () => {
    // Lowest three of nine: 10, 11 and 13.
    expect(indexOf([13, 14, 15, 11, 16, 14, 10, 15, 16])).toBe(11.3);
  });
  it('only looks at the last 20 rounds', () => {
    const result = handicap(play([12, ...Array<number>(20).fill(14)]));
    expect(result.rounds).toHaveLength(20);
    expect(result.index).toBe(14);
  });
  it('uses the slope and rating', () => {
    // (113 / 130) x (90 - 70.2) = 17.2, less 2 with three rounds.
    expect(handicap(play([18, 18, 18], { tee: { rating: 70.2, slope: 130 } })).index).toBe(15.2);
  });
  it('gives a plus handicap to someone better than scratch', () => {
    const { index } = handicap(play([0, 0, 0]));
    expect(formatIndex(index!)).toBe('+2.0');
    expect(formatIndex(12)).toBe('12.0');
  });
  it('never goes above 54', () => {
    expect(indexOf([85, 85, 85])).toBe(54);
  });
});

describe('Rule 3.1, very bad holes', () => {
  const withHole = (round: Round, hole: number, strokes: number): Round => ({
    ...round,
    scores: { ...round.scores, [hole]: { ...round.scores[hole]!, strokes } },
  });
  it('counts at most par + 5 before there is an index', () => {
    expect(handicap([withHole(fakeRound(0), 1, 12)]).rounds[0]!.adjustedScore).toBe(72 + 5);
  });
  it('then counts at most a net double bogey, using the hole handicaps', () => {
    const start = play([10, 10, 10, 10, 10]); // An index of 10.0, so a stroke on hole handicaps 1 to 10.
    const hard = withHole(fakeRound(0, { day: 9 }), 5, 12); // Par 4, hole handicap 1.
    const easy = withHole(fakeRound(0, { day: 9 }), 16, 12); // Par 3, hole handicap 18.
    expect(handicap([...start, hard]).rounds[0]!.adjustedScore).toBe(72 + 3);
    expect(handicap([...start, easy]).rounds[0]!.adjustedScore).toBe(72 + 2);
    expect(handicap([...start, easy]).guessedLimits).toBe(false);
  });
  it('allows the higher limit and says so when hole handicaps are missing', () => {
    const bare = (r: Round) => ({ ...r, holes: r.holes.map(({ number, par }) => ({ number, par })) });
    const rounds = [...play([10, 10, 10, 10, 10]), withHole(fakeRound(0, { day: 9 }), 16, 12)].map(bare);
    const result = handicap(rounds);
    expect(result.rounds[0]!.adjustedScore).toBe(72 + 3);
    expect(result.guessedLimits).toBe(true);
    expect(handicap(play([10, 10, 10, 10, 10]).map(bare)).guessedLimits).toBe(false);
  });
});

describe('nine-hole rounds', () => {
  const NINE = { rating: 36, slope: 113, nineHoles: true };
  it("matches the USGA's example: an index of 14.0 turns 7.2 into 15.7", () => {
    const start = play([14, 14, 14, 14, 14]);
    const nine = fakeRound(7, { day: 9, count: 9, tee: { ...NINE, rating: 35.8 } });
    const result = handicap([...start, nine]);
    expect(result.rounds[0]!.differential).toBe(15.7);
    expect(result.usesNineHoles).toBe(true);
  });
  it('six of them are enough for a first index', () => {
    const five = Array.from({ length: 5 }, (_, day) => fakeRound(6, { day, count: 9, tee: NINE }));
    expect(handicap(five)).toMatchObject({ index: null, holesNeeded: 9 });
    const { index, rounds } = handicap([...five, fakeRound(6, { day: 5, count: 9, tee: NINE })]);
    // The index agrees with the expected scores it is built on: 6 + 0.52 x 12.9 + 1.2 - 1 = 12.9.
    expect(index).toBe(12.9);
    expect(rounds[0]!.differential).toBe(13.9);
  });
});

describe('rounds that cannot be used', () => {
  it('leaves them out and counts why', () => {
    const unfinishedHole = fakeRound(10, { day: 4 });
    unfinishedHole.scores[18] = { strokes: null, putts: null, penalties: 0 };
    const rounds = [
      fakeRound(10, { day: 1, tee: null }),
      fakeRound(10, { day: 2, tee: { rating: 72, slope: 0 } }),
      fakeRound(5, { day: 3, count: 9, tee: EVEN_TEE }),
      unfinishedHole,
      { ...fakeRound(10, { day: 5 }), finishedAt: null },
    ];
    expect(handicap(rounds)).toMatchObject({
      holesNeeded: 54,
      rounds: [],
      leftOut: { 'no-rating': 2, 'wrong-rating': 1, 'missing-scores': 1 },
    });
  });
});

describe('safeguards', () => {
  it('lowers every recent round after an exceptional one (Rule 5.9)', () => {
    const start = [20, 20, 20, 20, 20];
    // 7 better than 20.0: all six drop by 1. The lowest two are 12 and 19, less 1 with six rounds.
    expect(indexOf([...start, 13])).toBe(14.5);
    // 10 better: all six drop by 2. The lowest two are 8 and 18, less 1.
    expect(indexOf([...start, 10])).toBe(12);
    // 6 better: nothing extra.
    expect(indexOf([...start, 14])).toBe(16);
  });
  it('slows and then stops a rise above the lowest index (Rule 5.8)', () => {
    expect(capped(12.5, 10)).toBe(12.5);
    expect(capped(14, 10)).toBe(13.5);
    expect(capped(20, 10)).toBe(15);
  });
  it('limits a run of bad rounds against the lowest index of the past year', () => {
    const good = play(Array<number>(20).fill(10));
    const bad = (from: number) => Array.from({ length: 20 }, (_, i) => fakeRound(30, { day: from + i }));
    expect(handicap([...good, ...bad(20)]).index).toBe(15);
    // Two years on, the low of 10 has expired and the index still in force is 15.
    expect(handicap([...good, ...bad(20), fakeRound(30, { day: 800 })]).index).toBe(20);
  });
});

it('gives the same answer whatever order rounds are stored in', () => {
  const rounds = play([13, 20, 15, 11, 16, 14, 10, 25, 16]);
  expect(handicap([...rounds].reverse()).index).toBe(handicap(rounds).index);
});
