import { describe, expect, it } from 'vitest';
import { areas, clock, rainLine, readForecast, ROUND_MS, sunsetLine, sunTimes } from './outlook';

const MIN = 60_000;
const HOUR = 60 * MIN;
const utc = (...t: [number, number, number, number, number]) => Date.UTC(t[0], t[1] - 1, t[2], t[3], t[4]);
const near = (actual: number, expected: number, minutes = 3) => expect(Math.abs(actual - expected)).toBeLessThan(minutes * MIN);

describe('sunset', () => {
  it('matches published times', () => {
    // Open-Meteo's own answer for this spot and day.
    near(sunTimes({ lat: 30.108, lon: -98 }, utc(2026, 12, 29, 20, 0))!.set, 1798587659_000);
    // Greenwich on the 2026 solstice: 03:43 and 20:21 UTC.
    const june = sunTimes({ lat: 51.48, lon: 0 }, utc(2026, 6, 21, 12, 0))!;
    near(june.rise, utc(2026, 6, 21, 3, 43));
    near(june.set, utc(2026, 6, 21, 20, 21));
  });

  it('is for today until the middle of the night, even when that is tomorrow in Greenwich', () => {
    const place = { lat: 35, lon: -100 };
    const { rise, set } = sunTimes(place, utc(2026, 7, 1, 18, 0))!;
    expect(sunTimes(place, set + HOUR)!.set).toBe(set);
    expect(sunTimes(place, rise - HOUR)!.set).toBe(set);
    near(sunTimes(place, set + 8 * HOUR)!.set, set + 24 * HOUR);
    const east = sunTimes({ lat: -35, lon: 175 }, utc(2026, 7, 1, 0, 0))!;
    expect(east.rise).toBeLessThan(utc(2026, 7, 1, 0, 0));
    expect(east.set).toBeGreaterThan(utc(2026, 7, 1, 0, 0));
  });

  it('has none where the sun stays up', () => {
    expect(sunTimes({ lat: 75, lon: 20 }, utc(2026, 6, 21, 12, 0))).toBeNull();
    expect(sunsetLine({ lat: 75, lon: 20 }, utc(2026, 6, 21, 12, 0))).toBeNull();
  });

  it('counts the holes left before dark', () => {
    const place = { lat: 0, lon: 0 };
    const { rise, set } = sunTimes(place, utc(2026, 3, 1, 12, 0))!;
    expect(sunsetLine(place, set - ROUND_MS)).toMatchObject({ detail: 'Time for 18 holes at 15 minutes a hole', warn: false });
    expect(sunsetLine(place, set - ROUND_MS + MIN)).toMatchObject({ detail: 'Time for about 17 holes at 15 minutes a hole', warn: true });
    expect(sunsetLine(place, set - 16 * MIN)!.detail).toBe('Time for about 1 hole at 15 minutes a hole');
    expect(sunsetLine(place, set - MIN)!.detail).toBe('Not enough daylight for a hole');
    expect(sunsetLine(place, set + MIN)!.text).toMatch(/^The sun set at /);
    expect(sunsetLine(place, rise - HOUR)).toMatchObject({ warn: false });
  });
});

describe('rain', () => {
  const START = utc(2026, 5, 1, 14, 0);
  const now = START + 20 * MIN;
  const reply = (chances: (number | null)[]) => ({
    hourly: { time: chances.map((_, i) => (START + i * HOUR) / 1000), precipitation_probability: chances },
  });
  const line = (chances: (number | null)[], when = now) => rainLine(readForecast(reply(chances), when)!, when);

  it('reads each number as the hour before its time', () => {
    // The first number is for the hour already over.
    expect(line([90, 0, 10, 5, 0, 20, 0, 0])).toEqual({ text: 'Rain unlikely', detail: 'Up to 20% chance in the next 4½ hours', warn: false });
    expect(line([0, 70, 0, 0, 0, 0, 0, 0])!.text).toBe('Rain likely now');
    expect(line([0, 0, 0, 40, 0, 0, 0, 0])!.text).toBe(`Rain possible from ${clock(START + 2 * HOUR)}`);
  });

  it('says when it goes from possible to likely', () => {
    expect(line([0, 0, 30, 45, 80, 0, 0, 0])).toEqual({
      text: `Rain possible from ${clock(START + HOUR)}, likely from ${clock(START + 3 * HOUR)}`,
      detail: 'Up to 80% chance in the next 4½ hours',
      warn: true,
    });
  });

  it('ignores rain after the round', () => {
    expect(line([0, 0, 0, 0, 0, 0, 100, 100])!.warn).toBe(false);
  });

  it('says nothing when part of the round is missing', () => {
    expect(line([0, 0, null, 0, 0, 0, 0, 0])).toBeNull();
    expect(line([0, 0, 0])).toBeNull();
    expect(line([0, 0, 0, 0, 0, 0, 0, 0], now + 3 * HOUR)).toBeNull();
    for (const bad of [null, {}, { hourly: {} }, reply([null])]) expect(readForecast(bad, now)).toBeNull();
  });
});

it('writes times the short way', () => {
  expect(clock(new Date(2026, 4, 1, 14, 0).getTime())).toBe('2 PM');
  expect(clock(new Date(2026, 4, 1, 17, 36, 40).getTime())).toBe('5:37 PM');
});

it('keeps one course for each area, latest first', () => {
  const place = (name: string, lat: number, used: number) => ({ name, at: { lat, lon: 0 }, used });
  const all = [place('old', 0, 1), place('neighbour', 0.1, 3), place('trip', 5, 2), place('far', 9, 0)];
  expect(areas(all, 2).map((p) => p.name)).toEqual(['neighbour', 'trip']);
  expect(areas([], 2)).toEqual([]);
});
