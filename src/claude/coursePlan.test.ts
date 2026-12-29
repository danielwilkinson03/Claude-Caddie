import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { FAKE_ID, fakeCourse, fakeSpot } from '../course/fakeCourse';
import { parseCourses } from '../course/osm';
import type { Club, CourseNotes, HolePlan, Round } from '../types';
import { describeCourse, type CourseInputs } from './coursePlan';

// Made-up golfer, course and numbers.
const course = parseCourses(FAKE_ID, 'Example Links', fakeCourse.elements)[0]!;
const inputs = (change: Partial<CourseInputs> = {}): CourseInputs => ({
  course,
  neighbours: course.holes,
  notes: undefined,
  plans: course.holes.map(() => undefined),
  ...change,
});
const clubs: Club[] = [
  { id: 'd', name: 'Driver', carryYards: 240, order: 0 },
  { id: '7', name: '7 iron', carryYards: 150, order: 1 },
  { id: 'p', name: 'Putter', carryYards: 5, order: 2 },
  { id: 'x', name: 'New wood', carryYards: null, order: 3 },
];
const played = (strokes: number, change: Partial<Round> = {}): Round => ({
  id: `r${strokes}`,
  courseId: FAKE_ID,
  courseName: 'Example Links',
  startedAt: strokes,
  finishedAt: strokes + 1,
  holes: [{ number: 1, par: 4 }],
  currentHole: 1,
  scores: { 1: { strokes, putts: 2, penalties: 1, fairway: 'right' } },
  shots: [],
  ...change,
});
const holeOf = (n: number, from = inputs(), rounds: Round[] = []) =>
  describeCourse(from, rounds, clubs).holes.find((h) => h.hole === n)!;

describe('describeCourse', () => {
  it('gives the same distances from the tee as the course preview', () => {
    expect(holeOf(1)).toMatchObject({
      par: 4,
      holeLengthYards: 400,
      greenFromTeeYards: { front: 385, center: 400, back: 415 },
      hazardsFromTee: expect.arrayContaining([{ name: 'Water right', reachYards: 152, clearYards: 205 }]),
    });
  });
  it('says about how much each club leaves, only for clubs with a known distance', () => {
    expect(holeOf(1)).toMatchObject({
      teeShots: [
        { club: 'Driver', usualYards: 240, leavesAboutYards: expect.closeTo(160, -0.5) },
        { club: '7 iron', usualYards: 150, leavesAboutYards: expect.closeTo(250, -0.5) },
      ],
    });
    expect(holeOf(2)).not.toHaveProperty('teeShots'); // A par 3.
  });
  it('uses the tee and the shots he planned', () => {
    const plan: HolePlan = { id: 'x', tee: fakeSpot(50), spots: [fakeSpot(250)] };
    expect(holeOf(1, inputs({ plans: [plan] }))).toMatchObject({ holeLengthYards: 350, hisPlannedShotsYards: [200, 150] });
  });
  it('gives no green distance when the green is not on the map, until he marks it', () => {
    expect(holeOf(3)).toMatchObject({ greenFromTeeYards: null, teeShots: [] });
    const green = { ...fakeSpot(520, 380), accuracyM: 3, at: 1 };
    const notes: CourseNotes = { id: FAKE_ID, name: 'Example Links', holes: [{ number: 3, par: 4 }], greens: { 3: green }, tee: null };
    expect(holeOf(3, inputs({ notes }))).toMatchObject({ par: 4, greenFromTeeYards: { front: null, center: expect.any(Number) } });
  });
  it('says when a hole is not on the map', () => {
    expect(holeOf(4)).toMatchObject({ notOnMap: true });
    expect(holeOf(4)).not.toHaveProperty('holeLengthYards');
  });
  it('sums up his finished rounds on this course only', () => {
    const rounds = [played(4), played(7), played(3, { courseId: 'way/2' }), played(9, { finishedAt: null })];
    expect(holeOf(1, inputs(), rounds).hisScoresHere).toMatchObject({
      timesPlayed: 2,
      averageStrokes: 5.5,
      bestStrokes: 4,
      penalties: 2,
      fairwaysMissedRight: 2,
    });
    expect(holeOf(2, inputs(), rounds).hisScoresHere).toEqual({ timesPlayed: 0 });
  });
  it('never contains a position', () => {
    const plan: HolePlan = { id: 'x', tee: fakeSpot(50), spots: [fakeSpot(250)] };
    const sent = JSON.stringify(describeCourse(inputs({ plans: [plan] }), [played(4)], clubs));
    expect(sent).not.toMatch(/"(lat|lon|at|tee|spots|line)"|30\.0|-40\.0|39\.99/);
  });
});
