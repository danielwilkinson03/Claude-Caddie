import { describe, expect, it } from 'vitest';
import { bagOf, clubDistance, lengthsByClub, moveClub, suggestClub } from '../clubs/clubs';
import { distanceYards } from '../course/geo';
import { describe as describeGps, FRESH_MS, isAccurate } from '../gps/gps';
import type { Club, GpsFix, Round } from '../types';
import {
  activeRound, addShot, answersOf, changeShot, countedScore, holesMissingShots, insertShot, insertShotAt, missingShots, showShot, neighbour, newRound, placeShot, removeShot, setPar, setScore, shotLength, toPar, totals,
} from './round';

const YARD_LAT = 0.9144 / 110_574.28; // Degrees of latitude in a yard at the equator, on the GPS (WGS-84) earth shape.
let clock = 1000;
const at = (yards: number, accuracyM = 4): GpsFix => ({ lat: yards * YARD_LAT, lon: 0, accuracyM, at: clock++ });

const start = (holes = 3): Round =>
  newRound('r', { id: 'c', name: 'Example', holes: Array.from({ length: holes }, (_, i) => ({ number: i + 1, par: 4 })) }, 0);

describe('distances', () => {
  it('matches known ground distances', () => {
    // WGS-84 geodesics: 1/100 degree of longitude at the equator is 1113.19 m; of latitude at 45° is 1111.32 m.
    expect(distanceYards({ lat: 0, lon: 0 }, { lat: 0, lon: 0.01 }) * 0.9144).toBeCloseTo(1113.19, -1);
    const north = distanceYards({ lat: 44.995, lon: 7 }, { lat: 45.005, lon: 7 }) * 0.9144;
    expect(Math.abs(north / 1111.32 - 1)).toBeLessThan(0.005);
    expect(distanceYards({ lat: 45, lon: 7 }, { lat: 45, lon: 7 })).toBe(0);
  });
});

describe('scoring', () => {
  it('compares only scored holes with par', () => {
    let round = setScore(start(), 1, { strokes: 5, putts: 2 });
    round = setScore(setPar(round, 2, 3), 2, { strokes: 2 });
    expect(totals(round)).toEqual({ strokes: 7, toPar: 0, putts: 2, puttHoles: 1, holesScored: 2 });
  });

  it('never keeps more putts than strokes', () => {
    expect(setScore(setScore(start(), 1, { putts: 4 }), 1, { strokes: 3 }).scores[1]!.putts).toBe(3);
  });

  it('shows par the way golfers do', () => {
    expect([toPar(0), toPar(3), toPar(-2)]).toEqual(['E', '+3', '−2']);
  });

  it('resumes the newest unfinished round', () => {
    const [a, b, done] = [{ ...start(), startedAt: 1 }, { ...start(), startedAt: 2 }, { ...start(), startedAt: 3, finishedAt: 4 }];
    expect(activeRound([a, b, done])).toBe(b);
    expect(activeRound([done])).toBeUndefined();
  });

  it('stops at the first and last hole, and follows playing order', () => {
    const back = newRound('r', { id: 'c', name: 'x', holes: [10, 11, 1].map((number) => ({ number, par: 4 })) }, 0);
    expect(back.currentHole).toBe(10);
    expect([neighbour(back, -1), neighbour({ ...back, currentHole: 11 }, 1), neighbour({ ...back, currentHole: 1 }, 1)]).toEqual([null, 1, null]);
  });
});

describe('shots', () => {
  it('ends each shot where the next one starts', () => {
    const round = addShot(addShot(start(), 'a', 1, at(0), 0), 'b', 1, at(240), 0);
    expect(round.shots.map(shotLength)).toEqual([{ yards: 240 }, { yards: null, why: 'open' }]);
  });

  it('does not join shots on different holes', () => {
    const round = addShot(addShot(start(), 'a', 1, at(0), 0), 'b', 2, at(300), 0);
    expect(shotLength(round.shots[0]!)).toEqual({ yards: null, why: 'open' });
  });

  it('keeps an end the golfer marked', () => {
    let round = changeShot(addShot(start(), 'a', 1, at(0), 0), 'a', { end: at(150) });
    round = addShot(round, 'b', 1, at(170), 0);
    expect(shotLength(round.shots[0]!)).toEqual({ yards: 150 });
  });

  it('keeps a marked end when the next shot, taken on the same GPS reading, is removed', () => {
    const here = at(150);
    let round = changeShot(addShot(start(), 'a', 1, at(0), 0), 'a', { end: here, endMarked: true });
    round = removeShot(addShot(round, 'b', 1, here, 0), 'b');
    expect(shotLength(round.shots[0]!)).toEqual({ yards: 150 });
  });

  it('gives no distance when either end was weak or missing', () => {
    const weak = addShot(addShot(start(), 'a', 1, at(0), 0), 'b', 1, at(200, 30), 0);
    expect(shotLength(weak.shots[0]!)).toEqual({ yards: null, why: 'weak-gps' });
    const none = addShot(addShot(start(), 'a', 1, null, 0), 'b', 1, at(200), 0);
    expect(shotLength(none.shots[0]!)).toEqual({ yards: null, why: 'no-gps' });
  });

  it('gives no distance to or from a spot he tapped on the map', () => {
    const spot = { ...at(150), accuracyM: 0, tapped: true };
    const round = addShot(addShot(addShot(start(), 'a', 1, at(0), 0), 'b', 1, spot, 0), 'c', 1, at(300), 0);
    expect(round.shots.slice(0, 2).map(shotLength)).toEqual([{ yards: null, why: 'tapped' }, { yards: null, why: 'tapped' }]);
    expect(isAccurate(spot)).toBe(false);
  });

  it('fills in a late position for the shot and the end of the one before, once', () => {
    let round = addShot(addShot(start(), 'a', 1, at(0), 0), 'b', 1, null, 0);
    round = placeShot(round, 'b', at(210));
    expect(shotLength(round.shots[0]!)).toEqual({ yards: 210 });
    expect(placeShot(round, 'b', at(999))).toBe(round);
    expect(placeShot(round, 'deleted', at(1))).toBe(round);
  });

  it('joins the shots either side of one that is removed', () => {
    let round = addShot(addShot(addShot(start(), 'a', 1, at(0), 0), 'b', 1, at(100), 0), 'c', 1, at(250), 0);
    round = removeShot(round, 'b');
    expect(round.shots.map((s) => s.id)).toEqual(['a', 'c']);
    expect(shotLength(round.shots[0]!)).toEqual({ yards: 250 });
    expect(shotLength(removeShot(round, 'c').shots[0]!)).toEqual({ yards: null, why: 'open' });
  });
});

describe('fixing shots', () => {
  const two = () => addShot(addShot(start(), 'a', 1, at(0), 100), 'b', 1, at(240), 200);

  it('stops claiming a distance for the shot before a forgotten one', () => {
    const round = insertShot(two(), 'x', 1, 'b', 999);
    expect(round.shots.map((s) => s.id)).toEqual(['a', 'x', 'b']);
    expect(round.shots.map((s) => s.at)).toEqual([100, 150, 200]);
    expect(round.shots.map((s) => shotLength(s).yards)).toEqual([null, null, null]);
    // Removing it again brings the measured distance back.
    expect(shotLength(removeShot(round, 'x').shots[0]!)).toEqual({ yards: 240 });
  });

  it('keeps an end he marked himself', () => {
    let round = changeShot(addShot(start(), 'a', 1, at(0), 100), 'a', { end: at(150), endMarked: true });
    round = insertShot(addShot(round, 'b', 1, at(170), 200), 'x', 1, 'b', 999);
    expect(shotLength(round.shots[0]!)).toEqual({ yards: 150 });
  });

  it('adds a forgotten shot first or last', () => {
    expect(insertShot(two(), 'x', 1, 'a', 999).shots.map((s) => s.id)).toEqual(['x', 'a', 'b']);
    const last = insertShot(two(), 'x', 1, null, 50);
    expect(last.shots.map((s) => s.id)).toEqual(['a', 'b', 'x']);
    expect(last.shots[2]!.at).toBe(201);
    expect(insertShot(two(), 'x', 1, 'gone', 50).shots).toHaveLength(2);
  });

  it('adds up marked shots, putts and penalties only once putts are known', () => {
    expect(countedScore(two(), 1)).toBeNull();
    expect(countedScore(setScore(two(), 1, { putts: 2, penalties: 1 }), 1)).toBe(5);
    expect(countedScore(setScore(start(), 1, { putts: 2 }), 1)).toBeNull();
  });
});

describe('filling in forgotten shots', () => {
  const spot = (yards: number) => ({ lat: yards * YARD_LAT, lon: 0 });
  const line = [spot(0), spot(400)];
  const played = () => addShot(addShot(start(), 'a', 1, at(0), 100), 'b', 1, at(300), 200);

  it('counts what is missing only when the score and putts are known', () => {
    expect(missingShots(setScore(played(), 1, { strokes: 6 }), 1)).toBeNull();
    const round = setScore(setScore(played(), 1, { strokes: 6, putts: 2, penalties: 1 }), 2, { strokes: 4, putts: 2 });
    expect([missingShots(round, 1), missingShots(round, 2), missingShots(round, 3)]).toEqual([1, 2, null]);
    expect(holesMissingShots(round)).toEqual([{ hole: 1, missing: 1 }, { hole: 2, missing: 2 }]);
    expect(missingShots(setScore(round, 1, { strokes: 4 }), 1)).toBe(-1);
  });

  it('puts the shot in playing order, and calls nothing that touches it measured', () => {
    const round = insertShotAt(played(), 'x', 1, spot(180), line, 999);
    expect(round.shots.map((s) => s.id)).toEqual(['a', 'x', 'b']);
    expect(round.shots[1]!.start).toMatchObject({ tapped: true });
    expect(round.shots.map(shotLength)).toEqual([{ yards: null, why: 'tapped' }, { yards: null, why: 'tapped' }, { yards: null, why: 'open' }]);
    expect(lengthsByClub([changeShot(changeShot(round, 'a', { club: 'c' }), 'x', { club: 'c' })]).get('c') ?? []).toEqual([]);
    expect(shotLength(removeShot(round, 'x').shots[0]!)).toEqual({ yards: 300 });
    expect(insertShotAt(played(), 'x', 1, spot(390), line, 999).shots.map((s) => s.id)).toEqual(['a', 'b', 'x']);
    expect(insertShotAt(played(), 'x', 1, spot(-5), line, 999).shots.map((s) => s.id)).toEqual(['x', 'a', 'b']);
    expect(insertShotAt(start(), 'x', 1, spot(5), line, 999).shots.map((s) => s.id)).toEqual(['x']);
  });

  it('moves a spot he tapped, but never a GPS position or an end he marked', () => {
    const round = showShot(insertShotAt(played(), 'x', 1, spot(180), line, 999), 'x', spot(200), line, 1000);
    expect([round.shots[0]!.end, round.shots[1]!.start].map((p) => p!.at)).toEqual([1000, 1000]);
    expect(showShot(round, 'b', spot(1), line, 1001)).toBe(round);
    const marked = changeShot(played(), 'a', { end: at(150), endMarked: true });
    expect(shotLength(insertShotAt(marked, 'x', 1, spot(180), line, 999).shots[0]!)).toEqual({ yards: 150 });
  });
});

describe('showing where a listed shot was hit from', () => {
  const spot = (yards: number) => ({ lat: yards * YARD_LAT, lon: 0 });
  const line = [spot(0), spot(400)];
  const added = () => changeShot(insertShot(addShot(addShot(start(), 'a', 1, at(0), 100), 'b', 1, at(300), 200), 'x', 1, null, 999), 'x', { club: 'c', mishit: true });

  it('puts it in playing order, keeping its club', () => {
    const round = showShot(added(), 'x', spot(150), line, 1000);
    expect(round.shots.map((s) => s.id)).toEqual(['a', 'x', 'b']);
    expect(round.shots[1]).toMatchObject({ club: 'c', mishit: true, start: { tapped: true } });
    expect(round.shots.map((s) => shotLength(s).yards)).toEqual([null, null, null]);
    expect(round.shots[2]!.end).toBeNull();
    expect(round.shots.map((s) => s.at)).toEqual([100, 150, 200]);
  });

  it('gives the shots it leaves their distance back when it moves past them', () => {
    const round = showShot(showShot(added(), 'x', spot(150), line, 1000), 'x', spot(380), line, 1001);
    expect(round.shots.map((s) => s.id)).toEqual(['a', 'b', 'x']);
    expect(shotLength(round.shots[0]!)).toEqual({ yards: 300 });
    expect(shotLength(round.shots[1]!)).toEqual({ yards: null, why: 'tapped' });
  });
});

describe('after the round', () => {
  it('forgets the first putt when there were no putts', () => {
    const round = setScore(start(), 1, { putts: 2, firstPutt: '10to20' });
    expect(setScore(round, 1, { putts: 3 }).scores[1]!.firstPutt).toBe('10to20');
    expect(setScore(round, 1, { putts: 0 }).scores[1]).not.toHaveProperty('firstPutt');
  });

  it('leaves out the questions he skipped', () => {
    expect(answersOf(start())).toEqual([]);
    expect(answersOf({ ...start(), debrief: { feltGood: ' ', costMe: ' Rushing ', howIWas: '' } })).toEqual([{ question: 'What cost you strokes?', answer: 'Rushing' }]);
  });
});

describe('club suggestions', () => {
  const club = (id: string, carryYards: number | null, order: number, extra: Partial<Club> = {}): Club => ({ id, name: id, carryYards, order, ...extra });
  const clubs = [club('7i', 140, 1), club('5i', 165, 0), club('PW', null, 2), club('Putter', 20, 3), club('old', 150, 4, { retired: true })];
  const played = (id: string, lengths: number[]) => {
    let round = start();
    lengths.forEach((yards, i) => {
      round = addShot(round, `${id}${i}`, 1, at(0), 0);
      round = changeShot(round, `${id}${i}`, { club: id, end: at(yards) });
    });
    return round;
  };

  it('uses entered distances until there are five measured shots, then the middle one', () => {
    expect(clubDistance(clubs[0]!, lengthsByClub([played('7i', [150, 152, 151, 90])]))).toMatchObject({ yards: 140, shots: null });
    expect(clubDistance(clubs[0]!, lengthsByClub([played('7i', [150, 152, 151, 90, 153])]))).toMatchObject({ yards: 151, shots: 5 });
  });

  it('leaves mishits out of club distances', () => {
    const round = played('7i', [150, 152, 151, 40, 153]);
    expect(lengthsByClub([changeShot(round, '7i3', { mishit: true })]).get('7i')).toEqual([150, 152, 151, 153]);
  });

  it('moves a club in the bag, skipping retired ones, and stops at the ends', () => {
    const apply = (changed: Club[]) => bagOf(clubs.map((c) => changed.find((x) => x.id === c.id) ?? c)).map((c) => c.id);
    expect(apply(moveClub(clubs, 'Putter', -1))).toEqual(['5i', '7i', 'Putter', 'PW']);
    expect(moveClub(clubs, '5i', -1)).toEqual([]);
    expect(moveClub(clubs, 'Putter', 1)).toEqual([]);
  });

  it('picks the nearest club in the bag, never a putter, a retired club or an unknown one', () => {
    expect(suggestClub(150, clubs, new Map())!.club.id).toBe('7i');
    expect(suggestClub(500, clubs, new Map())!.club.id).toBe('5i');
    expect(suggestClub(15, clubs, new Map())!.club.id).toBe('7i');
    expect(suggestClub(150, [clubs[2]!], new Map())).toBeNull();
    expect(bagOf(clubs).map((c) => c.id)).toEqual(['5i', '7i', 'PW', 'Putter']);
  });
});

describe('GPS state', () => {
  const fix = { lat: 0, lon: 0, accuracyM: 5, at: 0 };
  it('says so when a reading is weak, old, missing or refused', () => {
    expect(describeGps(true, fix, null, 0).status).toBe('ok');
    expect(describeGps(true, { ...fix, accuracyM: 25 }, null, 0).status).toBe('weak');
    expect(describeGps(true, fix, null, FRESH_MS + 1)).toEqual({ status: 'searching', fix: null });
    expect(describeGps(true, null, 'unavailable', 0).status).toBe('unavailable');
    expect(describeGps(true, fix, 'denied', 0)).toEqual({ status: 'denied', fix: null });
    expect(describeGps(true, { ...fix, accuracyM: 2000 }, null, 0, true).status).toBe('approximate');
    expect(describeGps(false, fix, null, 0)).toEqual({ status: 'off', fix: null });
  });
});
