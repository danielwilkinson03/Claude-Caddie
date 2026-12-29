import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { HoleScore, Round } from '../types';
import { FAKE_ID, fakeCourse } from './fakeCourse';
import { averageOf, historyForClaude, holeHistory, usualTrouble } from './history';
import { parseCourses } from './osm';

const course = parseCourses(FAKE_ID, 'Example', fakeCourse.elements)[0]!;
const flipped = { ...course, id: 'flipped', holes: course.holes.map((h) => ({ ...h, number: h.number + 9 })) };
const lookup = (id: string) => [course, flipped].find((c) => c.id === id) ?? null;
let n = 0;
const round = (strokes: number | null, score: Partial<HoleScore> = {}, more: Partial<Round> = {}, hole = 1): Round => ({
  id: String(n), courseId: course.id, courseName: 'Example', startedAt: n++, finishedAt: 1, holes: [{ number: hole, par: 4 }],
  currentHole: hole, scores: { [hole]: { strokes, putts: null, penalties: 0, ...score } }, shots: [], ...more,
});
const strokes = (rounds: Round[], hole = 1) => holeHistory(course.id, hole, rounds, lookup).map((h) => h.strokes);

describe('hole history', () => {
  it('lists finished, scored rounds, newest first', () => {
    expect(strokes([round(5), round(4), round(null), round(9, {}, { finishedAt: null }), round(3, {}, { courseId: null })])).toEqual([4, 5]);
  });
  it('follows the hole into another course that shares it, and not by number alone', () => {
    expect(strokes([round(5), round(6, {}, { courseId: 'flipped' }, 10), round(7, {}, { courseId: 'elsewhere' })])).toEqual([6, 5]);
  });
  it('matches a hole missing from the map by course and number', () => {
    expect(strokes([round(5, {}, {}, 4), round(6, {}, {}, 5)], 4)).toEqual([5]);
  });
  it('names only trouble that keeps happening, out of the times it was recorded', () => {
    const played = holeHistory(course.id, 1, [
      round(6, { penalties: 1, fairway: 'right', putts: 3 }), round(6, { penalties: 1, fairway: 'right' }),
      round(4, { fairway: 'hit' }), round(4, { putts: 2 }), round(5),
    ], lookup);
    expect(averageOf(played)).toBe(5);
    expect(usualTrouble(played)).toEqual([{ what: 'Drive went right', times: 2, of: 3 }, { what: 'Penalty strokes', times: 2, of: 5 }]);
    expect(historyForClaude(played)).toMatchObject({ timesPlayed: 5, averageStrokes: 5, bestStrokes: 4 });
  });
  it('is empty for a course without an id or a hole never played', () => {
    expect(holeHistory(null, 1, [round(4)], lookup)).toEqual([]);
    expect(historyForClaude([])).toBeNull();
  });
});
