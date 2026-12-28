import { describe, expect, it } from 'vitest';
import { FAKE_ID, fakeCourse, fakeSpot } from './fakeCourse';
import { distanceYards } from './geo';
import { parseCourses } from './osm';
import type { CourseHole, Feature } from './osm';
import { greenMiddle, legsOf, pickedTee, planId, spotsAhead, teesFor } from './plan';
import { fitCourse } from './view';

const course = parseCourses(FAKE_ID, 'Example', fakeCourse.elements)[0]!;
const [one, two, three, four] = course.holes as [CourseHole, CourseHole, CourseHole, CourseHole];
const near = (n: number, want: number) => expect(Math.abs(n - want)).toBeLessThanOrEqual(1);
const teeBox = (up: number, right: number): Feature => ({
  id: `way/${up}/${right}`, kind: 'tee', lines: [],
  rings: [[fakeSpot(up - 5, right - 5), fakeSpot(up + 5, right - 5), fakeSpot(up + 5, right + 5), fakeSpot(up - 5, right + 5), fakeSpot(up - 5, right - 5)]],
});
const withTees = (...tees: Feature[]) => ({ ...course, features: [...course.features, ...tees] });

describe('tees', () => {
  it('lists where the map starts the hole first, then the other boxes', () => {
    const tees = teesFor(course, one);
    expect(tees).toHaveLength(2);
    near(tees[0]!.yards, 400); near(tees[1]!.yards, 350);
  });
  it('finds a back tee behind the start and drops one that plays the same length', () => {
    const tees = teesFor(withTees(teeBox(-30, 0), teeBox(52, 12)), one);
    expect(tees.map((t) => Math.round(t.yards / 10) * 10)).toEqual([400, 430, 350]);
  });
  it('ignores tee boxes further up the hole or nearer another hole', () => {
    expect(teesFor(withTees(teeBox(380, 30)), one)).toHaveLength(2);
    const neighbour = { ...two, wayId: -1, line: [fakeSpot(60, 40), fakeSpot(400, 40)] };
    const crowded = { ...withTees(teeBox(80, 38)), holes: [one, neighbour] };
    expect(teesFor(crowded, one)).toHaveLength(2);
  });
  it('finds a tee well behind the start, even beside the previous green', () => {
    const before = { ...two, wayId: -1, line: [fakeSpot(300, -90), fakeSpot(-55, -15)] };
    const tees = teesFor({ ...withTees(teeBox(-60, 0)), holes: [before, one] }, one);
    expect(tees).toHaveLength(3);
    near(tees[1]!.yards, 460);
  });
  it("leaves out tees of the property's other courses", () => {
    const blue = { ...two, wayId: -1, line: [fakeSpot(80, 34), fakeSpot(400, 90)] };
    const map = withTees(teeBox(84, 34));
    expect(teesFor(map, one)).toHaveLength(3);
    expect(teesFor(map, one, null, [...course.holes, blue])).toHaveLength(2);
  });
  it('picks the tee he tapped when another is only a few yards away', () => {
    const tees = teesFor(withTees(teeBox(8, 0)), { ...one, line: [fakeSpot(0), fakeSpot(400)] });
    const close = tees.find((t) => t.yards > 385 && t.yards < 395)!;
    expect(pickedTee(tees, close.at)).toBe(close);
  });
  it('measures a dogleg along its corners', () => {
    const [tee] = teesFor(course, three);
    near(tee!.yards, distanceYards(fakeSpot(0, 400), fakeSpot(250, 420)) + distanceYards(fakeSpot(250, 420), fakeSpot(520, 380)));
  });
  it('has none for a hole that is not on the map', () => {
    expect(teesFor(course, four)).toEqual([]);
  });
  it('falls back to the map start when a saved tee has gone', () => {
    const tees = teesFor(course, one);
    expect(pickedTee(tees, tees[1]!.at)).toBe(tees[1]);
    expect(pickedTee(tees, fakeSpot(90))).toBe(tees[0]);
    expect(pickedTee(tees, null)).toBe(tees[0]);
  });
});

it('keeps separate plans for each time round a nine', () => {
  const twice = { ...course, holes: [one, { ...one, number: 10 }] };
  expect(twice.holes.map((h) => planId(twice, h))).toEqual([String(one.wayId), `${one.wayId}#10`]);
});

describe('planned shots', () => {
  it('measures each one, ending at the middle of the green', () => {
    const legs = legsOf(fakeSpot(0), [fakeSpot(240), fakeSpot(330, 30)], greenMiddle(one, null));
    expect(legs).toHaveLength(3);
    near(legs[0]!.yards, 240); near(legs[1]!.yards, 95); near(legs[2]!.yards, 76);
  });
  it('drops a spot once he reaches or passes it, and keeps the numbers of the rest', () => {
    const spots = [fakeSpot(240, 10), fakeSpot(330, -10)];
    const left = (me: ReturnType<typeof fakeSpot> | null) => spotsAhead(one.line!, me, spots).map((s) => s.number);
    expect(left(null)).toEqual([1, 2]);
    expect(left(fakeSpot(-5))).toEqual([1, 2]);
    expect(left(fakeSpot(233, 10))).toEqual([2]);
    expect(left(fakeSpot(260, -40))).toEqual([2]);
    expect(left(fakeSpot(390))).toEqual([]);
  });
  it('keeps a spot beyond the corner of a dogleg while he stands short of it', () => {
    const line = [fakeSpot(0), fakeSpot(250), fakeSpot(250, 200)];
    const spots = [fakeSpot(280, -30)];
    expect(spotsAhead(line, fakeSpot(255, -5), spots)).toHaveLength(1);
    expect(spotsAhead(line, fakeSpot(255, 40), spots)).toHaveLength(0);
  });
  it('has no shot to a green that is not on the map, unless he marked it', () => {
    expect(legsOf(fakeSpot(0, 400), [], greenMiddle(three, null))).toEqual([]);
    near(legsOf(fakeSpot(320, 380), [], greenMiddle(three, fakeSpot(520, 380)))[0]!.yards, 200);
  });
});

it('fits every hole on the course map with north at the top', () => {
  const v = fitCourse(course, 380, 400);
  for (const p of course.holes.flatMap((h) => h.line ?? []).map(v.toScreen)) {
    expect(p.x).toBeGreaterThan(0); expect(p.x).toBeLessThan(380);
    expect(p.y).toBeGreaterThan(0); expect(p.y).toBeLessThan(400);
  }
  expect(v.toScreen(fakeSpot(400)).y).toBeLessThan(v.toScreen(fakeSpot(0)).y);
});
