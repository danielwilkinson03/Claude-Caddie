import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { fakeCourse, FAKE_ID, fakeSpot } from '../course/fakeCourse';
import { pack } from '../course/pack';
import { store } from '../storage/store';
import type { GpsFix, Round } from '../types';
import { collectYards } from './distanceGuard';
import { distancesFromHere } from './distances';

const round = { courseId: FAKE_ID } as Round;
const standing = (up: number, accuracyM = 4): GpsFix => ({ ...fakeSpot(up), accuracyM, at: Date.now() });

it('gives Claude distances measured from where he stands', async () => {
  void store.put('courses', FAKE_ID, { ...fakeCourse, elements: fakeCourse.elements.map(pack), downloadedAt: 1 });
  const result = (await distancesFromHere(round, 1, standing(200))) as { centerYards: number };
  expect(Math.abs(result.centerYards - 200)).toBeLessThanOrEqual(1);
});

it('says why there is no distance instead of guessing', async () => {
  expect(await distancesFromHere(round, 1, null)).toEqual({ none: expect.stringContaining('GPS') });
  expect(await distancesFromHere({ ...round, courseId: null }, 1, standing(0))).toHaveProperty('none');
  expect(await distancesFromHere(round, 9, standing(0))).toHaveProperty('none');
  expect(await distancesFromHere(round, 1, standing(200, 80))).toMatchObject({ centerYards: null });
});

it('adds wind and a plays-like estimate that the answer checker accepts', async () => {
  void store.put('courses', FAKE_ID, { ...fakeCourse, elements: fakeCourse.elements.map(pack), downloadedAt: 1 });
  // Hole 1 plays due north.
  const weather = { at: Date.now() - 5 * 60_000, tempF: 70, windMph: 10, gustMph: 18, windFromDeg: 0 };
  const result = await distancesFromHere({ ...round, weather }, 1, standing(200));
  expect(result).toMatchObject({
    centerYards: 200,
    conditions: { weather: { minutesOld: 5, windOnThisShot: 'into you' }, playsLikeYards: 220, note: expect.stringContaining('hills') },
  });
  const yards = new Set<number>();
  collectYards(result, yards);
  expect(yards.has(220)).toBe(true);
  expect(await distancesFromHere({ ...round, courseId: null, weather }, 1, null)).toMatchObject({ none: expect.any(String), conditions: { weather: { windFrom: 'N' } } });
  expect(await distancesFromHere({ ...round, weather: { ...weather, at: 1 } }, 1, standing(200))).not.toHaveProperty('conditions');
});
