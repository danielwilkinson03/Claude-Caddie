import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { Club, GpsFix, Round, Shot } from '../types';
import { fakeRound } from '../stats/fakeRounds';
import { clubStats, currentHole, gameStats, roundDetail, roundSummary } from './gameData';

// Made-up golfer, course and numbers.
const fix = (lat: number, accuracyM = 5): GpsFix => ({ lat, lon: 0, accuracyM, at: 0 });
/** One yard north is this many degrees of latitude. */
const YARD = 0.9144 / 111_195;
const shot = (id: string, hole: number, club: string | null, yards: number, accuracyM = 5): Shot => ({
  id,
  hole,
  club,
  start: fix(0, accuracyM),
  end: fix(yards * YARD),
  at: Number(id),
});
const clubs: Club[] = [
  { id: 'c7', name: '7 iron', carryYards: 145, order: 0 },
  { id: 'old', name: 'Old wood', carryYards: 200, order: 1, retired: true },
];
const round: Round = {
  id: 'r1',
  courseId: null,
  courseName: 'Test Links',
  startedAt: new Date(2026, 5, 1, 9).getTime(),
  finishedAt: 1,
  currentHole: 1,
  holes: [
    { number: 1, par: 4 },
    { number: 2, par: 3 },
    { number: 3, par: 5 },
  ],
  scores: {
    1: { strokes: 4, putts: 2, penalties: 0 },
    2: { strokes: 5, putts: 3, penalties: 1 },
    3: { strokes: null, putts: null, penalties: 0 },
  },
  shots: [shot('1', 1, 'c7', 150), shot('2', 1, 'c7', 140), shot('3', 2, 'c7', 160), shot('4', 2, null, 90)],
};

describe('clubStats', () => {
  it('uses measured shots, flags small samples and skips retired clubs', () => {
    const stats = clubStats(clubs, [round]);
    expect(stats).toHaveLength(1);
    expect(stats[0]).toMatchObject({
      club: '7 iron',
      enteredCarryYards: 145,
      measuredShots: 3,
      enoughShotsToTrust: false,
    });
    expect(Math.abs(stats[0]!.medianTotalYards! - 150)).toBeLessThanOrEqual(1);
  });
  it('leaves out shots with weak GPS and says why', () => {
    const weak = { ...round, shots: [shot('1', 1, 'c7', 150, 40)] };
    expect(clubStats(clubs, [weak])[0]).toMatchObject({ measuredShots: 0 });
    expect(roundDetail(weak, clubs).holes[0]!.shots[0]).toMatchObject({
      measuredYards: null,
      whyNotMeasured: expect.stringContaining('weak'),
    });
  });
  it('has no measured distance without measured shots', () => {
    expect(clubStats(clubs, [])[0]).not.toHaveProperty('medianTotalYards');
  });
});

describe('scoring', () => {
  it('counts only holes with a score', () => {
    expect(roundSummary(round)).toMatchObject({
      date: '2026-06-01',
      holesOnCourse: 3,
      holesScored: 2,
      totalStrokes: 9,
      toPar: 2,
      pars: 1,
      doublesOrWorse: 1,
      penalties: 1,
      threePuttsOrWorse: 1,
      greensInRegulation: 1,
      averagePuttsPerHole: 2.5,
      averageToParOnPar5s: null,
    });
  });
  it('leaves unfinished rounds out of game statistics', () => {
    expect(gameStats([round, { ...round, id: 'r2', finishedAt: null }]).finishedRounds).toBe(1);
  });
  it('handles no rounds at all', () => {
    expect(gameStats([]).allRounds).toMatchObject({ holesScored: 0, averageToParPerHole: null });
  });
});

describe('handicap, fairways and trend', () => {
  it('gives the same estimate as the Stats screen, and says it is not official', () => {
    const rounds = [0, 1, 2, 3, 4].map((day) => fakeRound(10, { day }));
    expect(gameStats(rounds).handicap).toMatchObject({ estimatedHandicapIndex: '10.0', official: false, roundsUsable: 5 });
    expect(gameStats(rounds).trend).toEqual({ roundsNeeded: 5 });
  });
  it('says why there is no handicap', () => {
    expect(gameStats([round]).handicap).toMatchObject({
      estimatedHandicapIndex: null,
      moreHolesNeeded: 54,
      roundsLeftOut: [{ rounds: 1, why: 'no course rating and slope entered' }],
    });
  });
  it('lists a round with shots but no scores without letting it into the averages', () => {
    const stats = gameStats([{ ...round, scores: {} }]);
    expect(stats.recentRounds).toHaveLength(1);
    expect(stats.allRounds.holesScored).toBe(0);
  });
  it('includes the fairway on par 4s and 5s, and marks mishits', () => {
    const detail = roundDetail(
      { ...round, scores: { 1: { ...round.scores[1]!, fairway: 'left' } }, shots: [{ ...shot('1', 1, 'c7', 40), mishit: true }] },
      clubs,
    );
    expect(detail.holes[0]).toMatchObject({ fairway: 'left', shots: [{ mishit: true }] });
    expect(detail.holes[1]).not.toHaveProperty('fairway');
  });
});

it('never includes GPS coordinates in anything sent to Claude', () => {
  const sent = JSON.stringify([roundDetail(round, clubs), currentHole(round, 1, clubs, [round]), gameStats([round])]);
  expect(sent).not.toMatch(/"(lat|lon|start|end|accuracyM)"/);
});

describe('what he adds himself', () => {
  it('passes on his answers and first putts, and nothing for those he skipped', () => {
    expect(roundDetail(round, clubs)).not.toHaveProperty('inHisOwnWords');
    const told = roundDetail(
      {
        ...round,
        scores: { ...round.scores, 1: { ...round.scores[1]!, firstPutt: '20to40' } },
        debrief: { feltGood: '', costMe: 'Rushing', howIWas: '' },
      },
      clubs,
    );
    expect(told).toMatchObject({ inHisOwnWords: [{ question: 'What cost you strokes?', answer: 'Rushing' }] });
    expect(told.holes[0]).toMatchObject({ firstPuttJudgedByEye: '20 to 40 feet' });
    expect(told.holes[1]).not.toHaveProperty('firstPuttJudgedByEye');
  });
});
