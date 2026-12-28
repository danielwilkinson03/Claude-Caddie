import { expect, it } from 'vitest';
import type { Weather } from '../types';
import { compass, describeWind, estimate, recentWeather, tooWindy, windAngle } from './playsLike';

const calm: Weather = { at: 0, tempF: 70, windMph: 0, gustMph: null, windFromDeg: 0 };
const wind = (windMph: number, windFromDeg: number): Weather => ({ ...calm, windMph, windFromDeg });
const NORTH = 0;
const yards = (...args: Parameters<typeof estimate>) => estimate(...args)?.yards;

it('changes nothing on a calm, mild, level shot', () => {
  expect(yards(150, NORTH, calm, 0)).toBe(150);
});

it('plays longer into the wind and shorter, by less, with it', () => {
  expect(yards(150, NORTH, wind(10, 0), 0)).toBe(165);
  expect(yards(150, NORTH, wind(10, 180), 0)).toBe(143);
  expect(yards(150, 180, wind(10, 180), 0)).toBe(165);
  expect(yards(150, NORTH, wind(10, 90), 0)).toBe(150);
  expect(yards(150, 350, wind(10, 10), 0)).toBe(164);
});

it('plays longer uphill and in the cold', () => {
  expect(yards(150, NORTH, calm, 5)).toBe(155);
  expect(yards(150, NORTH, calm, -5)).toBe(145);
  expect(yards(250, NORTH, { ...calm, tempF: 50 }, 0)).toBe(254);
  expect(yards(250, NORTH, { ...calm, tempF: 90 }, 0)).toBe(246);
});

it('says what it left out', () => {
  expect(estimate(150, NORTH, null, 5)).toEqual({ yards: 155, measured: 150, windCounted: false, riseYards: 5 });
  expect(estimate(150, NORTH, calm, null)).toMatchObject({ yards: 150, windCounted: true, riseYards: null });
});

it('gives no number when it would not mean anything', () => {
  expect(estimate(150, NORTH, null, null)).toBeNull();
  expect(estimate(20, NORTH, calm, 0)).toBeNull();
  expect(estimate(400, NORTH, calm, 0)).toBeNull();
  expect(estimate(150, NORTH, wind(35, 0), 0)).toBeNull();
});

it('knows when the wind is beyond the rules', () => {
  expect(tooWindy(wind(31, 0))).toBe(true);
  expect(tooWindy(wind(30, 0))).toBe(false);
  expect(tooWindy(null)).toBe(false);
});

it('drops weather after an hour', () => {
  expect(recentWeather(calm, 59 * 60_000)).toBe(calm);
  expect(recentWeather(calm, 61 * 60_000)).toBeNull();
  expect(recentWeather(undefined, 0)).toBeNull();
});

it('puts the wind in words', () => {
  expect(windAngle(10, 350)).toBe(20);
  expect(windAngle(350, 10)).toBe(-20);
  expect(describeWind(windAngle(0, 0))).toBe('into you');
  expect(describeWind(windAngle(45, 0))).toBe('into you from the right');
  expect(describeWind(windAngle(270, 0))).toBe('across from the left');
  expect(describeWind(windAngle(135, 0))).toBe('helping from the right');
  expect(describeWind(windAngle(180, 0))).toBe('helping');
  expect([0, 44, 315, 359].map(compass)).toEqual(['N', 'NE', 'NW', 'N']);
});
