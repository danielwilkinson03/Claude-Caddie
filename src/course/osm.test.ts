import { describe, expect, it } from 'vitest';
import { FAKE_ID, fakeCourse, fakeSpot } from './fakeCourse';
import { parseCourses, readHoleRef } from './osm';
import type { OsmElement } from './osm';

const parse = (elements: OsmElement[], id = FAKE_ID) => parseCourses(id, 'Example', elements);
const first = (elements: OsmElement[], id = FAKE_ID) => parse(elements, id)[0]!;
const hole = (id: number, ref: string, up: number, right: number, more = {}): OsmElement => ({
  type: 'way', id, tags: { golf: 'hole', ref, par: '4', ...more }, geometry: [fakeSpot(up, right), fakeSpot(up + 300, right)],
});

describe('reading a downloaded course', () => {
  const course = first(fakeCourse.elements);
  it('finds holes, par and stroke index', () => {
    expect(course.id).toBe(FAKE_ID);
    expect(course.holes).toHaveLength(9);
    expect(course.holes[0]!).toMatchObject({ number: 1, par: 4, parKnown: true, strokeIndex: 7 });
  });
  it('flips a hole that was drawn from green to tee', () => {
    expect(course.holes[1]!.line![0]!.lat).toBeCloseTo(fakeSpot(400, 200).lat, 8);
    expect(course.holes[1]!.green).not.toBeNull();
  });
  it('says what is missing instead of guessing', () => {
    expect(course.holes[2]!.green).toBeNull();
    expect(course.holes[3]!.line).toBeNull();
    expect(course.warnings.join(' ')).toContain('No green distances for hole 3.');
    expect(course.warnings.join(' ')).toContain('No map for holes 4, 5, 6, 7, 8 and 9.');
  });
  it('ignores holes on the neighbouring course', () => {
    const c = first([...fakeCourse.elements, hole(900, '4', 3000, 3000)]);
    expect(c.holes[3]!.line).toBeNull();
  });
  it('returns nothing when no holes are drawn', () => {
    expect(parse(fakeCourse.elements.slice(0, 1))).toEqual([]);
  });
});

describe('awkward map data', () => {
  it('reads the ways holes get numbered', () => {
    expect(readHoleRef('7')).toEqual({ number: 7, group: '' });
    expect(readHoleRef('Blue 7')).toEqual({ number: 7, group: 'Blue' });
    expect(readHoleRef('B7')).toEqual({ number: 7, group: 'B' });
    expect(readHoleRef('7A')).toEqual({ number: 7, group: 'A' });
    expect(readHoleRef('Hole 7')).toEqual({ number: 7, group: '' });
    expect(readHoleRef('')).toBeNull();
    expect(readHoleRef('1;10')).toBeNull();
  });
  it('joins an outline drawn in several pieces', () => {
    const a = fakeSpot(290, -10), b = fakeSpot(310, -10), c = fakeSpot(310, 10), d = fakeSpot(290, 10);
    const green: OsmElement = {
      type: 'relation', id: 50, tags: { golf: 'green' },
      members: [
        { type: 'way', ref: 1, role: 'outer', geometry: [a, b, c] },
        { type: 'way', ref: 2, role: 'outer', geometry: [a, d, c] },
      ],
    };
    const course = first([hole(10, '1', 0, 0), green], 'way/999');
    expect(course.holes[0]!.green?.rings).toHaveLength(1);
  });
  it('does not trust a shape tagged as both green and fairway', () => {
    const course = first(
      [hole(10, '1', 0, 0), { type: 'way', id: 51, tags: { golf: 'green;fairway' }, geometry: [fakeSpot(100, -20), fakeSpot(320, -20), fakeSpot(320, 20), fakeSpot(100, 20), fakeSpot(100, -20)] }],
      'way/999',
    );
    expect(course.holes[0]!.green).toBeNull();
  });
  it('separates two courses that share hole numbers', () => {
    const courses = parse(
      [hole(10, '1', 0, 0), hole(11, '1', 0, 1000), hole(12, '2', 320, 1000), hole(13, '2', 320, 0)],
      'way/999',
    );
    expect(courses.map((c) => c.id)).toEqual(['way/999#10', 'way/999#11']);
    expect(courses[0]!.holes[1]!.line![0]!.lon).toBeCloseTo(fakeSpot(0, 0).lon, 6);
    expect(courses[0]!.warnings[0]!).toContain('worked out');
  });
  it('offers combinations of named nines', () => {
    const nine = (name: string, first: number, right: number) =>
      Array.from({ length: 9 }, (_, i) => hole(first + i, `${name} ${i + 1}`, i * 310, right));
    const courses = parse([...nine('Red', 10, 0), ...nine('Blue', 30, 500)], 'way/999');
    expect(courses.map((c) => c.id)).toEqual(['way/999#Red', 'way/999#Blue', 'way/999#Red+Blue', 'way/999#Blue+Red']);
    expect(courses[2]!.holes).toHaveLength(18);
    expect(courses[2]!.holes[9]!.line).toEqual(courses[1]!.holes[0]!.line);
  });
});
