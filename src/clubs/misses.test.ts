import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { FAKE_ID, fakeCourse, fakeSpot } from '../course/fakeCourse';
import { distanceYards } from '../course/geo';
import { parseCourses } from '../course/osm';
import type { CourseHole } from '../course/osm';
import { greenMiddle } from '../course/plan';
import type { Club, HolePlan, LatLon, Round, Shot } from '../types';
import { lengthsByClub } from './clubs';
import { aimFor, missesForClaude, missPatterns } from './misses';
import type { MapLookup } from './misses';
import type { Situation } from './trouble';
import { adviseClub, describeAdvice, describeRate, describeUnchecked, terrainOf } from './trouble';

// The made-up course's hole 1 runs 400 yards straight north. Pond right at 150 to 200, bunkers left at 220 to 255,
// a stream across at 300, and the green in the middle of 385 to 415.
const course = parseCourses(FAKE_ID, 'Example', fakeCourse.elements)[0]!;
const one = course.holes[0] as CourseHole;
const green = greenMiddle(one, null)!;
const terrain = terrainOf(course, one)!;
const maps = (plan?: HolePlan): MapLookup => ({ course: (id) => (id === course.id ? course : null), mark: () => null, plan: () => plan });

const club = (id: string, carryYards: number | null, order: number): Club => ({ id, name: id, carryYards, order });
const fix = (p: LatLon, more = {}) => ({ ...p, accuracyM: 4, at: 0, ...more });
let n = 0;
const shot = (clubId: string, from: [number, number], to: [number, number], more: Partial<Shot> = {}): Shot => ({
  id: String(n++), hole: 1, club: clubId, start: fix(fakeSpot(...from)), end: fix(fakeSpot(...to)), at: n, ...more,
});
const round = (shots: Shot[], more: Partial<Round> = {}): Round => ({
  id: String(n++), courseId: course.id, courseName: 'Example', startedAt: 1000, finishedAt: 2000,
  holes: [{ number: 1, par: 4 }], currentHole: 1, scores: {}, shots, ...more,
});
const near = (value: number, want: number, by = 1) => expect(Math.abs(value - want)).toBeLessThanOrEqual(by);

describe('the assumed aim', () => {
  it('is the green when a club can reach it, and the middle of the hole when none can', () => {
    expect(aimFor(fakeSpot(250), one, green, [], 150)).toMatchObject({ kind: 'green' });
    const aim = aimFor(fakeSpot(0), one, green, [], 240)!;
    expect(aim.kind).toBe('line');
    near(aim.yards, 240, 3); near(distanceYards(aim.at, fakeSpot(240)), 0, 3);
  });
  it('follows a dogleg instead of cutting to the green', () => {
    const bent = { ...one, line: [fakeSpot(0), fakeSpot(250), fakeSpot(250, 200)] };
    const aim = aimFor(fakeSpot(0), bent, fakeSpot(250, 200), [], 200)!;
    near(distanceYards(aim.at, fakeSpot(200)), 0, 3);
  });
  it('is his planned spot until he gets close to it', () => {
    expect(aimFor(fakeSpot(0), one, green, [fakeSpot(210, 10)], 240)).toMatchObject({ kind: 'spot' });
    expect(aimFor(fakeSpot(180), one, green, [fakeSpot(210, 10)], 150)).toMatchObject({ kind: 'line' });
  });
  it('moves on to the next spot once he is close to one', () => {
    const aim = aimFor(fakeSpot(180), one, green, [fakeSpot(210), fakeSpot(330)], 240)!;
    expect(aim.kind).toBe('spot'); near(aim.yards, 150);
  });
  it('is unknown without a green to aim at', () => {
    expect(aimFor(fakeSpot(320), one, null, [], 240)).toBeNull();
  });
});

describe('miss pattern', () => {
  const clubs = [club('7i', 150, 0), club('D', 240, 1)];
  const at250 = (side: number, long: number, more: Partial<Shot> = {}) => shot('7i', [250, 0], [400 + long, side], more);
  it('counts left, right, short and long from the middle of the green', () => {
    const shots = [...Array(7).fill([15, 0]), [-15, 0], [0, -20], [2, 1], [3, 14]].map(([s, l]) => at250(s, l));
    const p = missPatterns(clubs, [round(shots)], maps()).get('7i')!;
    expect(p).toMatchObject({ enough: true, right: 7, left: 1, onLine: 3, short: 1, long: 1, pinHigh: 9, usualMiss: 'right' });
    near(p.middleSide, 15);
    expect(missesForClaude(p)).toMatchObject({ clearMiss: 'right', middleShotRightOfAimYards: p.middleSide });
  });
  it('names no usual miss from few shots or an even spread', () => {
    const few = missPatterns(clubs, [round(Array.from({ length: 9 }, () => at250(15, 0)))], maps()).get('7i')!;
    expect(few).toMatchObject({ enough: false, usualMiss: null });
    expect(missesForClaude(few)).toBeNull();
    const even = missPatterns(clubs, [round(Array.from({ length: 12 }, (_, i) => at250(i % 2 ? 15 : -15, 0)))], maps()).get('7i')!;
    expect(even.usualMiss).toBeNull();
  });
  it('leaves out anything not measured, not aimed, or not a real swing', () => {
    const weak = at250(9, 0); weak.start!.accuracyM = 40;
    const tapped = at250(9, 0); tapped.end = fix(fakeSpot(400, 9), { tapped: true });
    const out = [weak, tapped, at250(9, 0, { mishit: true }), at250(9, 0, { club: null }), at250(9, 0, { end: null }),
      shot('7i', [370, 0], [395, 5]), shot('7i', [250, 0], [255, 1]), at250(9, 0, { hole: 4 })];
    expect(missPatterns(clubs, [round(out), round([at250(9, 0)], { courseId: null })], maps()).size).toBe(0);
  });
  it('gives a tee shot at a far green only a left and right', () => {
    const p = missPatterns(clubs, [round([shot('D', [0, 0], [230, 30])])], maps()).get('D')!;
    expect(p).toMatchObject({ right: 1, short: 0, pinHigh: 0, long: 0 });
    near(p.middleSide, 30);
  });
  it('uses a plan only for rounds started after it was made', () => {
    const plan = { id: '2', tee: null, spots: [fakeSpot(230, 30)] };
    const kind = (savedAt?: number) =>
      missPatterns(clubs, [round([shot('D', [0, 0], [230, 30])])], maps({ ...plan, savedAt })).get('D')!.shots[0]!.aim;
    expect([kind(500), kind(1500), kind()]).toEqual(['spot', 'line', 'line']);
    // A 7 iron from the tee wasn't aimed at a spot 230 away.
    const short = missPatterns(clubs, [round([shot('7i', [0, 0], [150, 0])])], maps({ ...plan, savedAt: 500 })).get('7i')!;
    expect(short.shots[0]!.aim).toBe('line');
  });
});

describe('club advice around trouble', () => {
  const clubs = [club('Driver', 240, 0), club('4i', 180, 1), club('7i', 150, 2), club('PW', 110, 3)];
  /** Twelve shots from the tee with a club, that far on average and that far to one side. */
  const tee = (id: string, length: number, side: number) =>
    Array.from({ length: 12 }, (_, i) => shot(id, [0, 0], [length - 6 + i, side - 3 + (i % 3) * 3]));
  const advise = (rounds: Round[], from = fakeSpot(0), spots: LatLon[] = [], more: Partial<Situation> = {}) =>
    adviseClub({ from, course, hole: one, terrain, green, spots, ...more }, clubs, lengthsByClub(rounds), missPatterns(clubs, rounds, maps()))!;

  it('knows water, sand, a stream and land', () => {
    const at = (up: number, right: number) => terrain.at(terrain.flat.toXY(fakeSpot(up, right)));
    expect([at(175, 35), at(230, -24), at(301, 0), at(230, 0), at(400, 0)]).toEqual(['water', 'sand', 'water', null, null]);
  });
  it('sees no water on an island green', () => {
    const lake = { id: 'way/99', kind: 'water' as const, lines: [], rings: [[[340, -60], [460, -60], [460, 60], [340, 60], [340, -60]].map(([u, r]) => fakeSpot(u!, r!))] };
    const t = terrainOf({ ...course, features: [...course.features, lake] }, one)!;
    expect(t.at(t.flat.toXY(fakeSpot(400)))).toBeNull();
    expect(t.at(t.flat.toXY(fakeSpot(430)))).toBe('water');
  });
  it('sees a pond drawn inside a fairway', () => {
    const pond = { id: 'way/98', kind: 'water' as const, lines: [], rings: [[[210, -8], [240, -8], [240, 8], [210, 8], [210, -8]].map(([u, r]) => fakeSpot(u!, r!))] };
    const t = terrainOf({ ...course, features: [...course.features, pond] }, one)!;
    expect(t.at(t.flat.toXY(fakeSpot(225)))).toBe('water');
    expect(t.at(t.flat.toXY(fakeSpot(250)))).toBeNull();
  });
  it('advises for the exact spot asked about, however close', () => {
    const a = advise([], fakeSpot(0), [], { target: fakeSpot(40) });
    expect(a).toMatchObject({ club: { name: 'PW' }, aim: { kind: 'spot' }, inRange: null });
  });
  it('does not call a stream he flies over in range', () => {
    expect(advise([], fakeSpot(240)).inRange).toBeNull(); // 160 yards out, stream 60 ahead.
    expect(advise([], fakeSpot(140), [fakeSpot(320)]).inRange).toMatchObject({ side: 'across', reach: 160 }); // He can come up short.
  });
  it('gives the usual club and says nothing when its misses are safe', () => {
    const a = advise([round(tee('Driver', 235, 0))]);
    expect(a).toMatchObject({ club: { name: 'Driver' }, risk: null, insteadOf: null, tooFewShots: null });
    expect(describeAdvice(a)).toBeNull();
  });
  it('swaps to a club that stays clear, and says why', () => {
    const rounds = [round([...tee('4i', 180, 0), ...tee('Driver', 238, -24)])];
    const a = advise(rounds, fakeSpot(0), [fakeSpot(235)]);
    expect(a.club.name).toBe('Driver'); // Sand is worth less than finishing 55 yards short of the spot he chose.
    expect(a.risk).toMatchObject({ kind: 'sand', where: 'left' });
    const wet = [round([...tee('7i', 150, 0), ...tee('4i', 180, 35)])];
    const b = advise(wet, fakeSpot(0), [fakeSpot(175)]);
    expect(b).toMatchObject({ club: { name: '7i' }, insteadOf: { club: { name: '4i' }, risk: { kind: 'water', where: 'right' } } });
    expect(describeAdvice(b)).toMatch(/of your 4i shots reach water right\.$/);
  });
  it('keeps the usual club, with its warning, when nothing better has enough shots', () => {
    const a = advise([round(tee('4i', 180, 35))], fakeSpot(0), [fakeSpot(175)]);
    expect(a).toMatchObject({ club: { name: '4i' }, insteadOf: null, risk: { kind: 'water' } });
  });
  it('says when there are too few shots, and names water in range', () => {
    const a = advise([round(tee('4i', 180, 35).slice(0, 4))], fakeSpot(0), [fakeSpot(175)]);
    expect(a).toMatchObject({ club: { name: '4i' }, risk: null, tooFewShots: 4 });
    expect(describeUnchecked(a)).toBe('Misses not checked: 4 of the 10 tracked shots needed with 4i.');
    expect(describeAdvice(a)).toBe('Water right is in range, 152 to 205 yd.');
  });
  it('counts shots going shorter into the wind', () => {
    // From 125 the stream is 175 away: a 4 iron clears it easily with help, and comes down in it without.
    const rounds = [round(tee('4i', 180, 0))];
    expect(advise(rounds, fakeSpot(125), [fakeSpot(330)], { carryTo: () => 1.15 }).risk).toBeNull();
    expect(advise(rounds, fakeSpot(125), [fakeSpot(300)], { carryTo: () => 0.98 }).risk).toMatchObject({ kind: 'water' });
  });
  it('has nothing to say without any club distances', () => {
    expect(adviseClub({ from: fakeSpot(0), course, hole: one, terrain, green, spots: [] }, [club('X', null, 0)], new Map(), new Map())).toBeNull();
  });
  it('words rates simply', () => {
    expect([0.12, 0.33, 0.5, 0.9].map(describeRate)).toEqual(['About 1 in 8', 'About 1 in 3', 'About half', 'Most']);
  });
});
