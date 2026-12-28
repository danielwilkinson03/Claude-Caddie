import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { isDue, readWeather, weatherUrl } from './weather';

const MIN = 60_000;

it('sends only a rounded position', () => {
  const url = new URL(weatherUrl({ lat: 30.123456, lon: -40.987654 }));
  expect(url.searchParams.get('latitude')).toBe('30.12');
  expect(url.searchParams.get('longitude')).toBe('-40.99');
  expect(url.href).not.toMatch(/3456|7654/);
});

it('reads a reply, and refuses one with a gap', () => {
  const current = { time: 1000, interval: 900, temperature_2m: 61.5, wind_speed_10m: 8.1, wind_direction_10m: 250, wind_gusts_10m: 15 };
  expect(readWeather({ current })).toEqual({ at: 1_000_000, tempF: 61.5, windMph: 8.1, windFromDeg: 250, gustMph: 15 });
  expect(readWeather({ current: { ...current, wind_gusts_10m: null } })?.gustMph).toBeNull();
  expect(readWeather({ current: { ...current, wind_speed_10m: null } })).toBeNull();
  expect(readWeather({ error: true })).toBeNull();
  expect(readWeather(null)).toBeNull();
});

it('asks again every 15 minutes, and waits between failures', () => {
  const now = 1_000 * MIN;
  const read = (minutesAgo: number) => ({ at: now - minutesAgo * MIN, tempF: 70, windMph: 0, gustMph: null, windFromDeg: 0 });
  expect(isDue(null, 0, now)).toBe(true);
  expect(isDue(read(10), 0, now)).toBe(false);
  expect(isDue(read(16), 0, now)).toBe(true);
  expect(isDue(read(16), now - MIN, now)).toBe(false);
});
