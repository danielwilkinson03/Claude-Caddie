import { describe, expect, it } from 'vitest';
import type { Club, GpsFix, Shot } from '../types';
import { fakeRound } from './fakeRounds';
import { bestFirst, clubSpreads, comparableRounds, finishedRounds, overview, playedHoles, scoring, scoringOf, trend } from './stats';

describe('scoring', () => {
  it('averages by par and scales to 18 holes', () => {
    // One over on each of the first nine holes: five par 4s, two par 3s, two par 5s.
    expect(scoringOf([fakeRound(9)])).toMatchObject({
      holesScored: 18,
      averageToParPer18Holes: 9,
      averageToParOnPar3s: 0.5,
      averageToParOnPar4s: 0.5,
      averageToParOnPar5s: 0.5,
      pars: 9,
      bogeys: 9,
      puttsPer18Holes: 36,
      greensInRegulation: 9,
    });
  });
  it('counts fairways only where one was recorded, and never on a par 3', () => {
    const round = fakeRound(0, { fairway: 'hit' });
    round.scores[1]!.fairway = 'left';
    round.scores[2]!.fairway = 'right';
    round.scores[4]!.fairway = null;
    expect(scoringOf([round])).toMatchObject({
      fairwaysRecorded: 13, fairwaysHit: 11, fairwaysMissedLeft: 1, fairwaysMissedRight: 1,
    });
  });
  it('says nothing about putts that were not recorded', () => {
    expect(scoringOf([fakeRound(5, { putts: null })])).toMatchObject({
      holesWithPuttsRecorded: 0, averagePuttsPerHole: null, puttsPer18Holes: null, greensInRegulation: 0,
    });
  });
  it('counts a chip-in as a green missed and a hole-in-one as a green hit', () => {
    const hole = (strokes: number, putts: number) => ({ number: 1, par: 3, strokes, score: { strokes, putts, penalties: 0 } });
    expect(scoring([hole(2, 0)]).greensInRegulation).toBe(0);
    expect(scoring([hole(1, 0)]).greensInRegulation).toBe(1);
  });
});

describe('rounds', () => {
  it('uses only finished rounds with a score, newest first', () => {
    const rounds = [fakeRound(1, { day: 1 }), fakeRound(2, { day: 2 }), { ...fakeRound(3, { day: 3 }), finishedAt: null },
      { ...fakeRound(4, { day: 4 }), scores: {} }];
    expect(finishedRounds(rounds).map((r) => r.id)).toEqual(['r2', 'r1']);
  });
  it('compares only rounds of nine holes or more', () => {
    const short = fakeRound(1);
    for (let hole = 9; hole <= 18; hole++) delete short.scores[hole];
    expect(playedHoles(short)).toHaveLength(8);
    expect(comparableRounds([short, fakeRound(1, { day: 1, count: 9 })])).toHaveLength(1);
  });
});

describe('trend', () => {
  it('says how many more rounds it needs', () => {
    expect(trend([fakeRound(1), fakeRound(1, { day: 1 })])).toEqual({ roundsNeeded: 8 });
  });
  it('sets the last five rounds beside the five before', () => {
    const rounds = Array.from({ length: 11 }, (_, day) =>
      fakeRound(day < 6 ? 18 : 9, { day, penalties: day < 6 ? 1 : 0, fairway: day < 6 ? 'left' : 'hit' }),
    );
    expect(trend(rounds)).toEqual({
      roundsNeeded: 0,
      lastFive: { toParPer18Holes: 9, fairwaysHitPercent: 100, greensInRegulationPercent: 50, puttsPer18Holes: 36, penaltiesPer18Holes: 0 },
      fiveBefore: { toParPer18Holes: 18, fairwaysHitPercent: 0, greensInRegulationPercent: 0, puttsPer18Holes: 36, penaltiesPer18Holes: 18 },
    });
  });
});

describe('club distances', () => {
  const YARD = 0.9144 / 110_574.28; // Degrees of latitude in a yard at the equator.
  const at = (yards: number, accuracyM = 4): GpsFix => ({ lat: yards * YARD, lon: 0, accuracyM, at: 0 });
  const shot = (yards: number, change: Partial<Shot> = {}): Shot => ({
    id: `s${yards}`, hole: 1, club: 'c7', start: at(0), end: at(yards), at: 0, ...change,
  });
  const club: Club = { id: 'c7', name: '7 Iron', carryYards: 150, order: 0 };
  const spread = (shots: Shot[]) => clubSpreads([club], [{ ...fakeRound(0), shots }])[0]!;

  it('gives the middle shot and the middle half', () => {
    expect(spread([130, 140, 145, 150, 160].map((y) => shot(y)))).toMatchObject({
      shots: 5, enough: true, yards: { median: 145, from: 140, to: 150 },
    });
  });
  it('leaves out mishits and shots measured with weak GPS', () => {
    expect(spread([shot(140), shot(60, { mishit: true }), shot(300, { end: at(300, 60) })])).toMatchObject({
      shots: 1, enough: false, yards: { median: 140 },
    });
  });
  it('has no distance without a measured shot, even when one was typed in', () => {
    expect(spread([])).toMatchObject({ shots: 0, enough: false, yards: null });
  });
  it('skips the putter and clubs out of the bag', () => {
    const clubs = [club, { ...club, id: 'p', name: 'Putter' }, { ...club, id: 'x', retired: true }];
    expect(clubSpreads(clubs, [])).toHaveLength(1);
  });
});

describe('headline numbers', () => {
  it('counts only complete 18-hole rounds as a best, and leaves short rounds out of the average', () => {
    const cutShort = fakeRound(0, { day: 3 });
    for (let hole = 6; hole <= 18; hole++) delete cutShort.scores[hole];
    const rounds = [fakeRound(9, { day: 1 }), fakeRound(5, { day: 2 }), cutShort, fakeRound(0, { day: 4, count: 9 })];
    // Fourteen over across the 45 holes of the three rounds long enough to count.
    expect(overview(rounds)).toEqual({ rounds: 4, averageToParPer18Holes: 5.6, best18: 77 });
    expect(overview([cutShort])).toEqual({ rounds: 1, averageToParPer18Holes: null, best18: null });
  });
  it('puts the best round first, and rounds too short to compare last', () => {
    const short = fakeRound(0, { day: 5, count: 5 });
    const nine = fakeRound(3, { day: 1, count: 9 });
    const order = bestFirst([short, fakeRound(8, { day: 3 }), nine, fakeRound(4, { day: 2 })]);
    expect(order.map((r) => r.id)).toEqual(['r2', 'r1', 'r3', 'r5']);
  });
});
