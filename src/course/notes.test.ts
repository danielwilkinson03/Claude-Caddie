import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { store } from '../storage/store';
import type { OsmElement } from './osm';
import type { CourseNotes, GpsFix } from '../types';
import { markedGreen, measureHole } from './distances';
import { FAKE_ID, fakeCourse, fakeSpot } from './fakeCourse';
import { holeDistances } from './holeDistances';
import { ownCourse, playingOrder, readTee, teeFor, warningsFor, withGreen, withNotes, withPar } from './notes';
import { parseCourses } from './osm';
import { pack } from './pack';
import { markGreen, rememberPar, summarise } from './saved';

const course = parseCourses(FAKE_ID, 'Example', fakeCourse.elements)[0]!;
const empty: CourseNotes = { id: FAKE_ID, name: 'Example', holes: [], greens: {}, tee: null };
const fix = (up: number, right = 0, accuracyM = 4): GpsFix => ({ ...fakeSpot(up, right), accuracyM, at: Date.now() });
const near = (n: number | null | undefined, want: number) => expect(Math.abs((n ?? NaN) - want)).toBeLessThanOrEqual(1);

describe('greens he marked', () => {
  it('measures to the middle only, because the edges are unknown', () => {
    const g = markedGreen(fakeSpot(0), fix(400))!;
    near(g.center, 400);
    expect(g).toMatchObject({ front: null, back: null });
  });
  it('gives nothing from far away', () => expect(markedGreen(fakeSpot(-5000), fix(400))).toBeNull());
  it('fills in for a green missing from the map, but never replaces one that is there', () => {
    const three = course.holes[2]!;
    near(measureHole(fakeSpot(0, 400), course, three, fix(300, 400)).green!.center, 300);
    near(measureHole(fakeSpot(0), course, course.holes[0]!, fix(100)).green!.center, 400);
  });
  it('gives Claude the same distances, with or without a map', async () => {
    const own = ownCourse([], 'Example Meadow', 9);
    void store.put('courseNotes', own.id, withGreen(own, 2, fix(150)));
    const got = (await holeDistances(own.id, 2, fix(0)))!;
    near(got.centerYards, 150);
    expect(got.frontYards).toBeNull();
    expect(got.note).toContain('marked himself');
    expect(await holeDistances(own.id, 1, fix(0))).toBeNull();
    expect((await holeDistances(own.id, 2, fix(0, 0, 60)))!.centerYards).toBeNull();
    void store.put('courses', FAKE_ID, { ...fakeCourse, elements: fakeCourse.elements.map(pack), downloadedAt: 1 });
    void store.put('courseNotes', FAKE_ID, withGreen(empty, 3, fix(300, 400)));
    near((await holeDistances(FAKE_ID, 3, fix(0, 400)))!.centerYards, 300);
  });
});

describe('pars', () => {
  it('uses his par next time and stops warning about it', () => {
    const notes = withPar(empty, 4, 5);
    const holes = withNotes(summarise(course), notes).holes;
    expect(holes[3]!.par).toBe(5);
    expect(holes[0]).toEqual({ number: 1, par: 4, strokeIndex: 7 });
    expect(warningsFor(course, undefined).join()).toContain('Par is a guess on holes 4, 5');
    expect(warningsFor(course, notes).join()).toContain('Par is a guess on holes 5, 6');
    expect(warningsFor(course, withGreen(empty, 3, fix(300, 400))).join()).not.toContain('No green distances');
  });
  it('remembers a par corrected during a round', () => {
    const own = ownCourse([], 'Example Pines', 9);
    void store.put('courseNotes', own.id, own);
    rememberPar(own.id, own.name, 3, 3);
    expect(store.get('courseNotes', own.id)!.holes.map((h) => h.par)).toEqual([4, 4, 3, 4, 4, 4, 4, 4, 4]);
    rememberPar('way/77', 'Other', 1, 5);
    expect(store.get('courseNotes', 'way/77')!.holes).toEqual([{ number: 1, par: 5 }]);
  });
  it('does not bring back a course he removed', () => {
    rememberPar('own/gone', 'Gone', 1, 5);
    rememberPar(null, 'Round', 1, 5);
    expect(store.get('courseNotes', 'own/gone')).toBeUndefined();
  });
});

describe('courses without a map', () => {
  it('finds a remembered course by name and adds a missing back nine', () => {
    const nine = withPar(ownCourse([], ' Example Oaks ', 9), 1, 5);
    expect(nine.name).toBe('Example Oaks');
    expect(ownCourse([nine], 'example oaks', 9)).toBe(nine);
    const all = ownCourse([nine], 'Example Oaks', 18);
    expect(all.id).toBe(nine.id);
    expect(all.holes.map((h) => h.number)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(all.holes[0]!.par).toBe(5);
    expect(ownCourse([all], 'Example Oaks', 9).holes).toHaveLength(18);
  });
});

describe('which holes to play', () => {
  const holes = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4 }));
  const order = (...args: [Parameters<typeof playingOrder>[1], number?]) => playingOrder(holes, ...args).map((h) => h.number);
  it('plays all, front or back from any hole and wraps round', () => {
    expect(order('all')).toEqual(holes.map((h) => h.number));
    expect(order('all', 10)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(order('back')).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(order('front', 8)).toEqual([8, 9, 1, 2, 3, 4, 5, 6, 7]);
  });
});

describe('course and slope rating', () => {
  it('reads good numbers', () => {
    expect(readTee('71,4', ' 128 ', 18)).toEqual({ tee: { rating: 71.4, slope: 128 } });
    expect(readTee('35.7', '120', 9)).toEqual({ tee: { rating: 35.7, slope: 120, nineHoles: true } });
    expect(readTee('', '', 18)).toEqual({ tee: null });
  });
  it.each([['35.7', '120', 18], ['71.4', '120', 9], ['714', '128', 18], ['71.4', '', 18], ['', '128', 18], ['71.4', '12.5', 18], ['abc', '128', 18]] as const)(
    'refuses %s / %s for %i holes', (r, s, n) => expect(readTee(r, s, n)).toHaveProperty('problem'));
  it('counts only when the whole course was played', () => {
    const tee = { rating: 71.4, slope: 128 };
    expect(teeFor({ ...empty, tee }, 18, 18)).toEqual(tee);
    expect(teeFor({ ...empty, tee }, 18, 9)).toBeNull();
    // Entered while the course was only known as a nine.
    expect(teeFor({ ...empty, tee: { ...tee, nineHoles: true } }, 18, 18)).toBeNull();
    expect(teeFor({ ...empty, tee: { ...tee, nineHoles: true } }, 18, 9)).toMatchObject({ nineHoles: true });
    expect(teeFor({ ...empty, tee }, 9, 9)).toBeNull();
    expect(teeFor(undefined, 9, 9)).toBeNull();
  });
});

describe('one property listed as several courses', () => {
  const hole = (id: number, ref: string): OsmElement => ({ type: 'way', id, tags: { golf: 'hole', ref, par: '4' }, geometry: [fakeSpot(0, id * 50), fakeSpot(300, id * 50)] });
  const property = (id: string, elements: OsmElement[]) =>
    void store.put('courses', id, { format: 1, id, name: 'Example', downloadedAt: 1, elements: elements.map(pack) });
  const notes = (id: string) => store.get('courseNotes', id);

  it('shares a hole between the nine and all 18, and forgets it in both', () => {
    property('way/50', [hole(51, '1'), hole(52, '2')]);
    markGreen('way/50', 'Example', 2, fix(300));
    rememberPar('way/50#18', 'Example: all 18 holes', 5, 3);
    expect(notes('way/50#18')!.greens[2]).toBeDefined();
    expect(notes('way/50')!.holes).toEqual([{ number: 5, par: 3 }]);
    markGreen('way/50#18', 'Example: all 18 holes', 2, null);
    expect(notes('way/50')!.greens).toEqual({});
  });
  it('follows a hole to its other number, and touches no other hole', () => {
    const nine = (name: string, from: number) => Array.from({ length: 9 }, (_, i) => hole(from + i, `${name} ${i + 1}`));
    property('way/60', [...nine('Red', 100), ...nine('White', 200)]);
    markGreen('way/60#Red+White', 'Example', 3, fix(300));
    expect(Object.keys(notes('way/60#White+Red')!.greens)).toEqual(['12']);
    expect(Object.keys(notes('way/60#Red')!.greens)).toEqual(['3']);
    expect(notes('way/60#White')).toBeUndefined();
  });
});
