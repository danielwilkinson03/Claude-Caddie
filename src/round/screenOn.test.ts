import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { holdScreen, OVER_LOCK_MS, PRESSED, STAY_ON_MS } from './screenOn';

const page = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
const set = vi.fn();
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  set.mockClear();
  stop = holdScreen(page as unknown as Document, set);
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

it('stays on for two minutes after a touch, then lets the phone sleep but still shows over the lock', () => {
  expect(set).toHaveBeenLastCalledWith(true, true);
  vi.advanceTimersByTime(STAY_ON_MS - 1);
  page.dispatchEvent(new Event('pointerdown'));
  vi.advanceTimersByTime(STAY_ON_MS - 1);
  expect(set).toHaveBeenLastCalledWith(true, true);
  vi.advanceTimersByTime(1);
  expect(set).toHaveBeenLastCalledWith(true, false);
});

it('counts a press of the volume button as a touch', () => {
  vi.advanceTimersByTime(STAY_ON_MS);
  page.dispatchEvent(new Event(PRESSED));
  expect(set).toHaveBeenLastCalledWith(true, true);
});

it('gives the lock screen back when nobody has touched the app for a while', () => {
  vi.advanceTimersByTime(OVER_LOCK_MS);
  expect(set).toHaveBeenLastCalledWith(false, false);
});

it('gives the lock screen back on waking, even if the phone paused the timers', () => {
  vi.setSystemTime(Date.now() + OVER_LOCK_MS);
  page.dispatchEvent(new Event('visibilitychange'));
  expect(set).toHaveBeenLastCalledWith(false, false);
});

it('stays locked when the phone woke just before the limit', () => {
  vi.setSystemTime(Date.now() + OVER_LOCK_MS - 60_000);
  page.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(OVER_LOCK_MS);
  expect(set).toHaveBeenLastCalledWith(false, false);
});

it('lets go when he leaves the round', () => {
  stop();
  expect(set).toHaveBeenLastCalledWith(false, false);
  vi.advanceTimersByTime(OVER_LOCK_MS);
  expect(set).toHaveBeenCalledTimes(2);
});
