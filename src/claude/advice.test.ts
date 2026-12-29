import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { Advice, Club } from '../types';
import { adviceFor, checkDistances, ideasFrom, lostDistance, readSuggestions, replacedBy, type Suggestion } from './advice';
import type { CourseForClaude } from './coursePlan';

// Made-up golfer, course and numbers.
const clubs: Club[] = [{ id: '7', name: '7 iron', carryYards: 145, order: 0 }];
const hole = (n: number, text: string, courseId = 'way/1'): Suggestion => ({ id: `h${n}`, kind: 'hole', courseId, hole: n, text });
const saved = (s: Suggestion, savedAt = 1): Advice => ({ ...s, savedAt });
const focus = (id: string): Suggestion => ({ id, kind: 'focus', courseId: null, hole: null, text: 'Tee shots' });

describe('readSuggestions', () => {
  it('keeps whole suggestions and drops anything else', () => {
    const good = [hole(1, 'Aim left.'), focus('f')];
    expect(readSuggestions([...good, { ...focus('g'), courseId: 'way/1', hole: 2, extra: 1 }])).toEqual([...good, focus('g')]);
    for (const bad of [
      null, 'text', {}, { ...focus('f'), kind: 'club' }, { ...focus('f'), text: ' ' }, { ...focus('f'), text: 'x'.repeat(1001) },
      { ...focus('f'), id: 1 }, { ...hole(1, 'a'), courseId: null }, { ...hole(1, 'a'), hole: '1' },
    ])
      expect(readSuggestions([bad])).toEqual([]);
    expect(readSuggestions({ not: 'a list' })).toEqual([]);
  });
});

describe('checkDistances', () => {
  const course = {
    holes: [
      { hole: 1, greenFromTeeYards: { front: 385, center: 400, back: 415 } },
      { hole: 2, greenFromTeeYards: { front: 150, center: 160, back: 170 } },
    ],
  } as unknown as CourseForClaude;
  const check = (s: Suggestion) => checkDistances([s], [], clubs, (id) => (id === 'way/1' ? course : null))[0]!.text;

  it('keeps distances the app worked out for that hole and for his clubs', () => {
    const text = 'It is 400 yards to the middle. Your 7 iron goes 145 yards.';
    expect(check(hole(1, text))).toBe(text);
  });
  it('takes out invented distances, and ones that belong to another hole', () => {
    for (const text of ['Leave 90 yards in.', 'It is 160 yards to the middle.']) {
      expect(check(hole(1, text))).not.toMatch(/\d/);
      expect(lostDistance(check(hole(1, text)))).toBe(true);
    }
    expect(lostDistance(check({ ...focus('f'), text: 'Hit putts from 6 feet.' }))).toBe(true);
  });
  it('trusts only his clubs when the course is not on the phone', () => {
    expect(lostDistance(check(hole(1, 'It is 400 yards.', 'way/9')))).toBe(true);
  });
});

describe('saved advice', () => {
  const all = [
    saved(hole(1, 'Old plan')), saved({ ...hole(1, 'Other course'), id: 'o', courseId: 'way/2' }), saved(focus('f')),
    saved({ ...focus('p1'), kind: 'practice' }, 1), saved({ ...focus('p2'), kind: 'practice' }, 2),
  ];
  it('is found by course and hole', () => {
    expect(adviceFor(all, 'way/1', 1)?.text).toBe('Old plan');
    expect(adviceFor(all, 'way/1', 2)).toBeNull();
    expect(adviceFor(all, null, 1)).toBeNull();
  });
  it('lists the focus first, then the newest practice ideas', () => {
    expect(ideasFrom(all).map((a) => a.id)).toEqual(['f', 'p2', 'p1']);
  });
  it('is replaced by a new plan for the same hole or a new focus, but practice ideas add up', () => {
    const ids = (s: Suggestion) => replacedBy(all, s).map((a) => a.id);
    expect(ids({ ...hole(1, 'New'), id: 'n' })).toEqual(['h1']);
    expect(ids(focus('n'))).toEqual(['f']);
    expect(ids({ ...focus('n'), kind: 'practice' })).toEqual([]);
  });
});
