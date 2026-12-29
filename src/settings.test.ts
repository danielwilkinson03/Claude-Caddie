import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { changeSettings, DEFAULTS, getSettings } from './settings';
import { store } from './storage/store';

it('starts with the usual settings and saves only what he changes', async () => {
  await store.open();
  expect(getSettings()).toEqual(DEFAULTS);
  expect(DEFAULTS.volumeButtonMarksShot).toBe(false);
  await changeSettings({ volumeButtonMarksShot: true });
  await store.open();
  expect(getSettings()).toEqual({ ...DEFAULTS, volumeButtonMarksShot: true });
});
