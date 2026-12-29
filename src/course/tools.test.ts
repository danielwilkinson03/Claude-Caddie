import { expect, it } from 'vitest';
import type { ClubDistance } from '../clubs/clubs';
import { fakeSpot } from './fakeCourse';
import { distanceYards } from './geo';
import { bearingTo, clubLines, describeTilt, facingGreen, sideOf, spaced, turnTo } from './tools';

const club = (name: string, yards: number): ClubDistance => ({ club: { id: name, name, carryYards: yards, order: 0 }, yards, shots: null });
const HOLE = [fakeSpot(0), fakeSpot(400)];

it('draws each club line exactly as far away as the club goes', () => {
  const lines = clubLines(fakeSpot(20, 10), HOLE, fakeSpot(400), [club('Short', 100), club('Long', 240)]);
  expect(lines.map((l) => l.name)).toEqual(['Long', 'Short']);
  for (const l of lines) for (const p of l.points) expect(Math.abs(distanceYards(fakeSpot(20, 10), p) - l.yards)).toBeLessThan(0.1);
});

it('leaves out clubs that fly well past the green', () => {
  expect(clubLines(fakeSpot(250), HOLE, fakeSpot(400), [club('A', 176), club('B', 174), club('C', 150)]).map((l) => l.name)).toEqual(['B', 'C']);
});

it('follows a dogleg round the corner', () => {
  const [far] = clubLines(fakeSpot(0), [fakeSpot(0), fakeSpot(200), fakeSpot(200, 200)], fakeSpot(200, 200), [club('A', 250)]);
  const middle = far!.points[6]!;
  expect(distanceYards(middle, fakeSpot(200, 150))).toBeLessThan(3);
  const past = clubLines(fakeSpot(200, 60), [fakeSpot(0), fakeSpot(200), fakeSpot(200, 200)], fakeSpot(200, 200), [club('A', 100)]);
  expect(distanceYards(past[0]!.points[6]!, fakeSpot(200, 160))).toBeLessThan(3); // Not back towards the tee.
});

it('drops lines whose labels would touch', () => {
  expect(spaced([10, 20, 30, 55], (y) => y, 19)).toEqual([10, 30, 55]);
});

it('turns the short way round', () => {
  expect(bearingTo(fakeSpot(0), fakeSpot(0, 100))).toBeCloseTo(90, 0);
  expect(bearingTo(fakeSpot(0), fakeSpot(-100, 0))).toBeCloseTo(180, 0);
  expect([turnTo(10, 350), turnTo(350, 10), turnTo(90, 90)]).toEqual([20, -20, 0]);
});

it('describes a slope from where he looks at the green', () => {
  expect(sideOf(0, 0)).toBe('back');
  expect(sideOf(180, 0)).toBe('front');
  expect(sideOf(90, 0)).toBe('right');
  expect(sideOf(10, 100)).toBe('left');
  expect(describeTilt({ downhillDeg: 225, percent: 2.4 }, 0)).toBe('High at the back right, low at the front left. It falls about 2%.');
  expect(describeTilt({ downhillDeg: 225, percent: 0.4 }, 0)).toBe('Close to level overall.');
});

it('points short clubs toward the green when he is well off the hole', () => {
  const me = fakeSpot(250, 75);
  for (const l of clubLines(me, HOLE, fakeSpot(400), [club('A', 70), club('B', 100), club('C', 160)]))
    expect(Math.abs(turnTo(bearingTo(me, l.points[6]!), bearingTo(me, fakeSpot(400))))).toBeLessThan(6);
});

it('keeps front and back the same way round when he is beside or behind the green', () => {
  expect(turnTo(facingGreen(fakeSpot(420), fakeSpot(400), HOLE), 0)).toBeCloseTo(0, 0);
  expect(facingGreen(fakeSpot(400, -100), fakeSpot(400), HOLE)).toBeCloseTo(90, 0);
});
