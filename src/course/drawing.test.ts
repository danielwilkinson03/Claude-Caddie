import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { store } from '../storage/store';
import type { CourseDrawing, LatLon, PlacedHole } from '../types';
import { measureHole } from './distances';
import { finishOn, placeKey, withDrawing } from './drawing';
import { downloadCourse } from './download';
import type { SavedCourse } from './download';
import { FAKE_ID, fakeCourse, fakeSpot } from './fakeCourse';
import { distanceYards } from './geo';
import { rememberPar, canPlace, changeDrawing, coursesIn, getCourse, saveCourse, sameHole } from './saved';
import { parseCourses, readFeatures } from './osm';
import { pack } from './pack';
import { squaresFor } from './photos';
import { planId } from './plan';

/** The same made-up course, before anyone drew its holes, greens and sand. */
const bare: SavedCourse = {
  format: 1, id: FAKE_ID, name: 'Example Links', downloadedAt: 1,
  elements: fakeCourse.elements.filter((e) => e.tags?.leisure || e.tags?.natural).map(pack),
};
const edge = (up: number, right: number): LatLon[] =>
  Array.from({ length: 24 }, (_, i) => fakeSpot(up + 15 * Math.cos((i / 12) * Math.PI), right + 12 * Math.sin((i / 12) * Math.PI)));
const hole = (up = 400, right = 0, bends: LatLon[] = []): PlacedHole => ({ tee: fakeSpot(0, right), bends, green: edge(up, right) });
const drawing = (change: Partial<CourseDrawing>): CourseDrawing => ({ id: FAKE_ID, format: 1, count: 18, holes: {}, hazards: [], ...change });
const built = (d: CourseDrawing) => withDrawing(FAKE_ID, 'Example', [], [], d);

beforeEach(async () => {
  for (const c of ['courses', 'courseDrawings', 'courseNotes', 'greenSlopes'] as const) for (const { id } of [...store.list<string, { id: string }>(c)]) await store.delete(c, id);
});

describe('a course placed on the photo', () => {
  it('measures to the front, middle and back of the green he placed', () => {
    const [course] = built(drawing({ holes: { 1: hole() }, hazards: [{ id: 1, kind: 'bunker', edge: [fakeSpot(220, -30), fakeSpot(240, -30), fakeSpot(240, -18), fakeSpot(220, -18)] }] }));
    const first = course!.holes[0]!;
    expect(course!.holes).toHaveLength(18);
    expect(first).toMatchObject({ number: 1, par: 4, parKnown: false, fromPhoto: true });
    const { green, hazards } = measureHole(fakeSpot(0), course!, first);
    expect(green).toEqual({ front: 385, center: 400, back: 415, onGreen: false });
    expect(hazards).toMatchObject([{ kind: 'bunker', side: 'left', reach: 221 }]);
    expect(course!.holes[1]).toMatchObject({ line: null, green: null, wayId: null });
    expect(course!.notices).toEqual([expect.stringContaining('few yards off')]);
  });

  it('says which holes were placed for him until he has checked them', () => {
    const [course] = built(drawing({ holes: { 1: { ...hole(), unchecked: true }, 2: { ...hole(300, 200), unchecked: false } } }));
    expect(course!.holes.map((h) => !!h.unchecked).slice(0, 2)).toEqual([true, false]);
    expect(course!.notices.at(-1)).toMatch(/^Hole 1 was placed for you and not checked yet/);
  });

  it('offers a nine once or twice round, and 27 and 36 holes as eighteens', () => {
    const nine = built(drawing({ count: 9, holes: { 1: hole() } }));
    expect(nine.map((c) => [c.id, c.holes.length])).toEqual([['way/1', 9], ['way/1#twice', 18]]);
    expect(nine[1]!.holes[9]).toMatchObject({ number: 10, wayId: nine[0]!.holes[0]!.wayId, fromPhoto: true });
    const all = built(drawing({ count: 27, holes: { 19: hole() } }));
    expect(all.map((c) => c.holes.find((h) => h.line)?.number)).toEqual([undefined, 10, 1]);
    expect(built(drawing({ count: 36, holes: { 19: hole() } })).map((c) => c.holes.find((h) => h.line)?.number)).toEqual([undefined, 1]);
  });

  it('gives each hole on each property an id of its own, so plans never mix', () => {
    const d = drawing({ holes: { 1: hole(), 2: hole(300, 200) } });
    const ids = ['way/1', 'way/2', 'relation/1'].flatMap((id) => {
      const [c] = withDrawing(id, 'x', [], [], d);
      return c!.holes.slice(0, 2).map((h) => planId(c!, h));
    });
    expect(new Set(ids).size).toBe(6);
  });

  it('keeps his holes when the map gains them later, and fills his gaps from the map', () => {
    const map = parseCourses(FAKE_ID, 'Example', fakeCourse.elements);
    const [course] = withDrawing(FAKE_ID, 'Example', map, readFeatures(fakeCourse.elements).features, drawing({ count: 9, holes: { 1: hole(350) } }));
    expect(measureHole(fakeSpot(0), course!, course!.holes[0]!).green!.center).toBe(350);
    expect(course!.holes[1]).toMatchObject({ par: 3, parKnown: true });
    expect(course!.holes[1]!.fromPhoto).toBeUndefined();
  });

  it('fills only what the map is missing on a partly drawn course', () => {
    const map = parseCourses(FAKE_ID, 'Example', fakeCourse.elements);
    const d = drawing({ count: null, holes: { 1: hole(350), 3: { tee: null, bends: [], green: edge(520, 380) }, 4: hole(300, 300) } });
    const [course] = withDrawing(FAKE_ID, 'Example', map, [], d);
    expect(course!.holes[0]).toBe(course!.holes.find((h) => h.number === 1));
    expect(course!.holes[0]!.fromPhoto).toBeUndefined(); // The map has all of hole 1.
    expect(course!.holes[2]).toMatchObject({ par: 5, parKnown: true, fromPhoto: true });
    expect(course!.holes[2]!.line).toHaveLength(3);
    expect(course!.holes[3]).toMatchObject({ fromPhoto: true, par: 4 });
  });

  it('turns round a hole the map drew from green to tee', () => {
    const line = [fakeSpot(400), fakeSpot(200, 10), fakeSpot(0)];
    const turned = finishOn(line, edge(400, 0));
    expect(turned[0]).toEqual(fakeSpot(0));
    expect(distanceYards(turned.at(-1)!, fakeSpot(400))).toBeLessThan(1);
    expect(finishOn([...line].reverse(), edge(400, 0))).toEqual(turned);
  });

  it('shares a hole between a nine and its eighteen, and not between other loops', () => {
    expect([placeKey('way/1', 3), placeKey('way/1#18', 3), placeKey('way/1#Blue', 3)]).toEqual(['3', '3', 'Blue/3']);
  });
});

describe('on the phone', () => {
  it('downloads a course with no holes drawn, and gets photos of the whole property', async () => {
    expect(coursesIn(bare)).toEqual([]);
    const squares = squaresFor(bare);
    // 800 by 700 yards of ground.
    expect(squares.filter((s) => s.z === 17).length).toBeGreaterThanOrEqual(9);
    await saveCourse(bare);
    changeDrawing(bare, (d) => ({ ...d, count: 9, holes: { 1: hole() } }));
    expect(squaresFor(bare)).toBe(squares); // Placing holes never starts the photos again.
    expect(getCourse(FAKE_ID)!.holes[0]!.fromPhoto).toBe(true);
    expect(canPlace(FAKE_ID)).toBe(true);
  });

  it('gets photos of the whole property when only some of its holes are on the map', () => {
    const outlineOnly = squaresFor({ ...bare }).map((s) => s.key);
    const partly = squaresFor({ ...bare, elements: fakeCourse.elements.map(pack) }).map((s) => s.key);
    expect(outlineOnly.filter((key) => key.startsWith('17-') && !partly.includes(key))).toEqual([]);
  });

  it('keeps his par on both times round a nine', async () => {
    await saveCourse(bare);
    changeDrawing(bare, (d) => ({ ...d, count: 9, holes: { 2: hole() } }));
    rememberPar(FAKE_ID, 'Example', 2, 5);
    expect(sameHole(FAKE_ID, 'Example', 2).map((h) => `${h.id} ${h.hole}`)).toEqual(['way/1 2', 'way/1#twice 2', 'way/1#twice 11']);
    expect(store.get('courseNotes', 'way/1#twice')!.holes).toEqual([{ number: 2, par: 5 }, { number: 11, par: 5 }]);
  });

  it('forgets the slope of a green he moved, and keeps the others', async () => {
    await saveCourse(bare);
    changeDrawing(bare, (d) => ({ ...d, count: 18, holes: { 1: hole(), 2: hole(300, 200) } }));
    const tilt = { downhillDeg: 0, percent: 2 };
    await store.put('greenSlopes', FAKE_ID, { id: FAKE_ID, format: 1, fetchedAt: 2, greens: { 1: tilt, 2: tilt } });
    changeDrawing(bare, (d) => ({ ...d, holes: { ...d.holes, 1: hole(420) } }));
    expect(store.get('greenSlopes', FAKE_ID)!.greens).toEqual({ 2: tilt });
  });
});

it('still refuses an answer that has nothing of the course in it', async () => {
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ elements: [] }))) as typeof fetch;
  try {
    await expect(downloadCourse({ id: 'way/1', name: 'Example', place: '', awayM: null, bounds: { minlat: 0, minlon: 0, maxlat: 1, maxlon: 1 } }, 1)).rejects.toThrow('sent nothing');
  } finally {
    globalThis.fetch = fetchBefore;
  }
});
