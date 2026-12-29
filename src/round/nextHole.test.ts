import { describe, expect, it } from 'vitest';
import { fakeCourse, fakeSpot } from '../course/fakeCourse';
import { parseCourses, type Course } from '../course/osm';
import type { GpsFix, Round } from '../types';
import { follow, groundFor, newWalk, teeTime, verdict, type Walk } from './nextHole';
import { addShot, moveOn, newRound, setScore, shotsOn } from './round';

const course = parseCourses(fakeCourse.id, fakeCourse.name, fakeCourse.elements)[0]!;
// Hole 2's tee is 200 yards to the right of hole 1's green.
const ground = groundFor(course, 1, 2)!;
const base = newRound('r', { id: 'c', name: 'Example', holes: course.holes.map(({ number, par }) => ({ number, par })) }, 0);

const fixAt = (at: number, up: number, right = 0, accuracyM = 4): GpsFix => ({ ...fakeSpot(up, right), accuracyM, at });
/** Stands somewhere, with a reading each second. */
const stand = (walk: Walk, seconds: number, up: number, right = 0, round: Round = base, on = ground, accuracy = 4): Walk => {
  for (let i = 1; i <= seconds; i++) walk = follow(walk, fixAt((Math.max(walk.lastAt, 1000) + 1000), up, right, accuracy), on, round);
  return walk;
};
const start = newWalk('r', 1);

it('moves on when he has been on the green and stays on the next tee', () => {
  const green = stand(start, 5, 400);
  expect(verdict(green, ground, base)).toBe('stay');
  const tee = stand(green, 3, 400, 200);
  expect(verdict(tee, ground, base)).toBe('stay');
  expect(verdict(stand(tee, 2, 400, 200), ground, base)).toBe('go');
});

it('asks when a ball may have taken him to the next tee', () => {
  expect(verdict(stand(stand(start, 5, 200), 5, 400, 200), ground, base)).toBe('ask');
});

it('goes by the score when the phone slept on the green', () => {
  expect(verdict(stand(start, 5, 400, 200), ground, setScore(base, 1, { strokes: 4 }))).toBe('go');
});

it('counts a chip by the green as finishing the hole', () => {
  const chipped = addShot(base, 'chip', 1, fixAt(1000, 375), 1000);
  const tee = stand({ ...start, lastAt: 200_000 }, 5, 400, 200, chipped);
  expect(verdict(tee, ground, chipped)).toBe('go');
});

it('ignores weak GPS, walking past, and an unmapped hole', () => {
  const green = stand(start, 5, 400);
  expect(verdict(stand(green, 9, 400, 200, base, ground, 25), ground, base)).toBe('stay');
  expect(verdict(stand(stand(stand(green, 2, 400, 200), 1, 400, 100), 2, 400, 200), ground, base)).toBe('stay');
  expect(groundFor(course, 3, 4)).toBeNull();
  expect(groundFor(null, 1, 2)).toBeNull();
  expect(groundFor(course, 3, null)).toBeNull();
});

it('leaves a hole he chose alone until he walks off the tee and comes back', () => {
  const scored = setScore(base, 1, { strokes: 4 });
  const looking = stand(newWalk('r', 1, true), 30, 400, 200, scored);
  expect(verdict(looking, ground, scored)).toBe('stay');
  expect(verdict(stand(stand(looking, 1, 400, 100, scored), 5, 400, 200, scored), ground, scored)).toBe('go');
});

describe('a tee beside the green', () => {
  const near: Course = {
    ...course,
    holes: course.holes.map((h) => (h.number === 2 ? { ...h, line: [fakeSpot(400, 40), fakeSpot(100, 200)] } : h)),
  };
  const beside = groundFor(near, 1, 2)!;
  it('asks, because he may be chipping from there', () => {
    const tee = stand(stand(start, 5, 400), 5, 400, 40, base, beside);
    expect(verdict(tee, beside, base)).toBe('ask');
    expect(verdict(stand(tee, 1, 400, 0, base, beside), beside, base)).toBe('stay');
    expect(verdict(tee, beside, setScore(base, 1, { strokes: 4 }))).toBe('go');
  });
});

it('keeps asking after he tees off without answering', () => {
  const tee = stand(start, 5, 400, 200);
  const drove = addShot(base, 'drive', 1, fixAt(tee.lastAt, 400, 200), tee.lastAt);
  expect(verdict(stand(tee, 5, 300, 200, drove), ground, drove)).toBe('ask');
  expect(verdict(stand(tee, 5, 300, 200), ground, base)).toBe('stay');
});

it('takes a tee shot marked too early to the next hole, and brings it back', () => {
  const chip = addShot(base, 'chip', 1, fixAt(1000, 375), 1000);
  const tee = stand({ ...start, lastAt: 200_000 }, 5, 400, 200, chip);
  // Marked as the phone woke up, before the first reading.
  const early = addShot(chip, 'drive', 1, fixAt(200_500, 400, 200), 200_500);
  expect(shotsOn(early, 1)[0]!.end).not.toBeNull();
  const moved = moveOn(early, 1, 2, teeTime(tee));
  expect(moved.currentHole).toBe(2);
  expect(shotsOn(moved, 1)).toEqual([expect.objectContaining({ id: 'chip', end: null })]);
  expect(shotsOn(moved, 2).map((s) => s.id)).toEqual(['drive']);
  expect({ ...moveOn(moved, 2, 1, teeTime(tee)) }).toEqual(early);
});

it('never gives the shot before a length from a shot that moved', () => {
  const chip = addShot(base, 'chip', 1, fixAt(1000, 375), 1000);
  const drive = addShot(chip, 'drive', 1, fixAt(2000, 400, 200), 2000);
  const ended = { ...drive, shots: drive.shots.map((s) => (s.id === 'drive' ? { ...s, end: fixAt(3000, 250, 200), endMarked: true } : s)) };
  const moved = moveOn(ended, 1, 2, 1500);
  expect(shotsOn(moved, 1)[0]!.end).toBeNull();
  expect(shotsOn(moved, 2)[0]!.end).toMatchObject({ at: 3000 });
});
