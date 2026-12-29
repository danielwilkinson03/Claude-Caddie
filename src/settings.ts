import { store, useDoc } from './storage/store';
import type { Settings } from './types';

const ID = 'app';

/** What each switch does until he changes it. */
export const DEFAULTS: Settings = { volumeButtonMarksShot: false, nextHoleByItself: true };

/** Switches from Settings. Any that were never saved have their usual value. */
export const getSettings = (): Settings => ({ ...DEFAULTS, ...store.get('settings', ID) });

export function useSettings(): Settings {
  return { ...DEFAULTS, ...useDoc('settings', ID) };
}

export const changeSettings = (change: Partial<Settings>) => store.put('settings', ID, { ...store.get('settings', ID), ...change });
