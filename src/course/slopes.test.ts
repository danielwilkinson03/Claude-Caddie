import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { isUsable } from '../storage/validate';
import { fakeCourse, fakeSpot } from './fakeCourse';
import { distanceMetres, projectionAt } from './geo';
import type { LatLon } from './geo';
import { parseCourses } from './osm';
import { pack } from './pack';
import { findSlopes, gridOn, knownTilt, readReply, tiltOf } from './slopes';
import type { LoadHeights } from './slopes';

const green = parseCourses(fakeCourse.id, 'Example', fakeCourse.elements)[0]!.holes[0]!.green!;
const flat = projectionAt(fakeSpot(400));
/** A survey of made-up ground, `spacingM` apart, with a few centimetres of error. */
const survey = (metres: (x: number, y: number) => number, spacingM = 1): LoadHeights => async (places) =>
  places.map((p, i) => {
    const { x, y } = flat.toXY(p);
    return { metres: 100 + metres(x, y) + 0.03 * Math.sin(i * 12.9898), spacingM };
  });
const tilt = async (load: LoadHeights) => {
  const { flat: xy, places } = gridOn(green);
  return tiltOf(xy, await load(places));
};

it('finds the downhill direction and how steep it is', async () => {
  for (const [x, y, deg] of [[0, -0.02, 0], [-0.02, 0, 90], [0, 0.02, 180], [0.02, 0, 270]] as const) {
    const found = (await tilt(survey((px, py) => px * x + py * y)))!;
    expect(Math.abs(((found.downhillDeg - deg + 540) % 360) - 180)).toBeLessThan(8);
    expect(found.percent).toBeCloseTo(2, 0);
  }
});

it('says it cannot tell from coarse, missing or scattered heights', async () => {
  const slope = (x: number) => x * 0.03;
  expect(await tilt(survey(slope, 10))).toBeNull();
  expect(await tilt(async (places) => places.map(() => null))).toBeNull();
  const some = survey(slope);
  expect(await tilt(async (places) => (await some(places)).map((h, i) => (i % 5 ? h : null)))).toBeNull();
});

it('says it cannot tell when a green falls more than one way', async () => {
  expect(await tilt(survey((x, y) => 0.01 * x - 0.008 * (x * x + y * y)))).toBeNull();
  expect(await tilt(survey((x) => x * 0.3))).toBeNull(); // Not a green.
  expect(await tilt(survey((x, y) => 0.02 * x + (y > 9 ? 6 : 0)))).toBeNull(); // A bank inside the outline.
});

it('calls a level green level', async () => {
  expect((await tilt(survey(() => 0)))!.percent).toBeLessThan(0.5);
});

it('asks only for places on the green, away from its edge', () => {
  const { places } = gridOn(green);
  expect(places.length).toBeGreaterThan(80);
  for (const p of places) expect(distanceMetres(p, fakeSpot(400))).toBeLessThan(13);
});

it('matches heights to places by number, whatever order they come in', () => {
  const reply = { samples: [{ locationId: 2, value: '12.5', resolution: 1 }, { locationId: 0, value: 'NoData', resolution: 1 }] };
  expect(readReply(reply, 3)).toEqual([null, null, { metres: 12.5, spacingM: 1 }]);
  expect(() => readReply({ error: {} } as never, 3)).toThrow();
});

it('saves one item for each course, by hole number, that a backup accepts', async () => {
  const asked: LatLon[][] = [];
  const saved = { ...fakeCourse, format: 1 as const, elements: fakeCourse.elements.map(pack), downloadedAt: 5 };
  const load = survey((x) => x * 0.02);
  const [item] = await findSlopes(saved, undefined, (places) => (asked.push(places), load(places)), 9);
  expect(asked).toHaveLength(2); // Holes 1 and 2. Hole 3 has no green on the map.
  expect(item).toMatchObject({ id: fakeCourse.id, fetchedAt: 9, greens: { 1: { percent: expect.any(Number) } } });
  expect(Object.keys(item!.greens)).toEqual(['1', '2']);
  expect(isUsable('greenSlopes', item!.id, JSON.parse(JSON.stringify(item)))).toBe(true);
});

it('keeps the greens that worked, asks again only for the rest, and drops slopes from an older map', async () => {
  const saved = { ...fakeCourse, format: 1 as const, elements: fakeCourse.elements.map(pack), downloadedAt: 5 };
  const load = survey((x) => x * 0.02);
  let calls = 0;
  const [first] = await findSlopes(saved, undefined, (places) => (++calls === 1 ? Promise.reject(new Error('busy')) : load(places)), 9);
  expect(Object.keys(first!.greens)).toEqual(['2']);
  calls = 0;
  const [second] = await findSlopes(saved, () => first, (places) => (calls++, load(places)), 10);
  expect(calls).toBe(1);
  expect(Object.keys(second!.greens)).toEqual(['1', '2']);
  expect(knownTilt(second, saved, 1)).toBeTruthy();
  expect(knownTilt(second, { ...saved, downloadedAt: 11 }, 1)).toBeUndefined();
});

it('does not trust a spacing given in degrees', () => {
  expect(readReply({ samples: [{ locationId: 0, value: '12', resolution: 0.00009 }] }, 1)).toEqual([null]);
});
