import type { Position } from '@capacitor/geolocation';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let report: (position: Position | null, error?: unknown) => void;
const clearWatch = vi.fn(async () => undefined);

vi.mock('@capacitor/geolocation', () => ({
  Geolocation: {
    watchPosition: async (_options: unknown, callback: typeof report) => {
      report = callback;
      return 'watch';
    },
    getCurrentPosition: () => new Promise(() => undefined),
    checkPermissions: async () => ({ location: 'granted', coarseLocation: 'granted' }),
    clearWatch: () => clearWatch(),
  },
}));

const { currentGps, waitForFix, WAIT_MS } = await import('./gps');

const reading = (latitude: number, accuracy: number) =>
  ({ timestamp: Date.now(), coords: { latitude, longitude: 0, accuracy } }) as Position;

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => vi.useRealTimers());

it('turns GPS on by itself, takes the first accurate reading, then turns it off', async () => {
  const waiting = waitForFix();
  await vi.advanceTimersByTimeAsync(1000);
  report(reading(1, 40));
  await vi.advanceTimersByTimeAsync(1000);
  report(reading(2, 5));
  expect(await waiting).toMatchObject({ lat: 2, accuracyM: 5 });
  await vi.advanceTimersByTimeAsync(0);
  expect(currentGps().status).toBe('off');
  expect(clearWatch).toHaveBeenCalled();
});

it('settles for the best weak reading', async () => {
  const waiting = waitForFix();
  await vi.advanceTimersByTimeAsync(1000);
  report(reading(1, 25));
  report(reading(2, 40));
  await vi.advanceTimersByTimeAsync(WAIT_MS);
  expect(await waiting).toMatchObject({ lat: 1, accuracyM: 25 });
});

it('ignores a reading from after the wait, when the phone was in a pocket and timers were paused', async () => {
  const waiting = waitForFix();
  await vi.advanceTimersByTimeAsync(1000);
  vi.setSystemTime(Date.now() + 120_000);
  report(reading(9, 3));
  expect(await waiting).toBeNull();
});

it.each(['OS-PLUG-GLOC-0003', 'OS-PLUG-GLOC-0007', 'OS-PLUG-GLOC-0017'])('says location is off for %s', async (code) => {
  const waiting = waitForFix();
  await vi.advanceTimersByTimeAsync(100);
  report(null, { code });
  expect(currentGps().status).toBe('denied');
  await vi.advanceTimersByTimeAsync(WAIT_MS);
  await waiting;
});
