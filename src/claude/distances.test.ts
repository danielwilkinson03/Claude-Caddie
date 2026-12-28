import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { fakeCourse, FAKE_ID, fakeSpot } from '../course/fakeCourse';
import { pack } from '../course/pack';
import type { GpsState } from '../gps/gps';
import { store } from '../storage/store';
import type { Round } from '../types';
import { distancesFromHere } from './distances';

const round = { courseId: FAKE_ID } as Round;
const standing = (up: number, accuracyM = 4): GpsState => ({
  status: 'ok',
  fix: { ...fakeSpot(up), accuracyM, at: Date.now() },
});

it('gives Claude distances measured from where he stands', async () => {
  void store.put('courses', FAKE_ID, { ...fakeCourse, elements: fakeCourse.elements.map(pack), downloadedAt: 1 });
  const result = (await distancesFromHere(round, 1, standing(200))) as { centerYards: number };
  expect(Math.abs(result.centerYards - 200)).toBeLessThanOrEqual(1);
});

it('says why there is no distance instead of guessing', async () => {
  const noFix: GpsState = { status: 'searching', fix: null };
  expect(await distancesFromHere(round, 1, noFix)).toEqual({ none: expect.stringContaining('GPS') });
  expect(await distancesFromHere({ ...round, courseId: null }, 1, standing(0))).toHaveProperty('none');
  expect(await distancesFromHere(round, 9, standing(0))).toHaveProperty('none');
  expect(await distancesFromHere(round, 1, standing(200, 80))).toMatchObject({ centerYards: null });
});
