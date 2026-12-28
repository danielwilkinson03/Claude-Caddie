import { describe, expect, it } from 'vitest';
import { hazardsAhead, judgeGps, measureHole, pickHazards } from './distances';
import { FAKE_ID, fakeCourse, fakeSpot } from './fakeCourse';
import { parseCourses } from './osm';
import type { CourseHole, Feature } from './osm';

const course = parseCourses(FAKE_ID, 'Example', fakeCourse.elements)[0]!;
const [one, two, three, four] = course.holes as [CourseHole, CourseHole, CourseHole, CourseHole];
const near = (n: number | null | undefined, want: number) => expect(Math.abs((n ?? NaN) - want)).toBeLessThanOrEqual(1);

describe('green distances', () => {
  it('measures front, centre and back from the tee', () => {
    const g = measureHole(fakeSpot(0), course, one).green!;
    near(g.front, 385); near(g.center, 400); near(g.back, 415);
  });
  it('measures along the line he is playing from the side', () => {
    const g = measureHole(fakeSpot(400, -100), course, one).green!;
    near(g.front, 88); near(g.center, 100); near(g.back, 112);
  });
  it('measures a hole that was drawn backwards', () => {
    near(measureHole(fakeSpot(400, 200), course, two).green!.center, 160);
  });
  it('drops front and back once he is on the green', () => {
    expect(measureHole(fakeSpot(395), course, one).green).toMatchObject({ onGreen: true, front: null, back: null });
  });
  it('gives nothing when the green or hole is not on the map', () => {
    expect(measureHole(fakeSpot(0, 400), course, three).green).toBeNull();
    expect(measureHole(fakeSpot(0), course, four)).toEqual({ away: false, green: null, hazards: [] });
  });
  it('gives nothing when he is nowhere near the hole', () => {
    expect(measureHole(fakeSpot(-5000), course, one)).toEqual({ away: true, green: null, hazards: [] });
  });
});

describe('hazards', () => {
  const fromTee = hazardsAhead(fakeSpot(0), one, course.features);
  it('lists them nearest first with reach and carry', () => {
    expect(fromTee.map((h) => [h.kind, h.side, h.count])).toEqual([
      ['water', 'right', 1], ['bunker', 'left', 2], ['water', 'across', 1], ['bunker', 'right', 1],
    ]);
    near(fromTee[0]!.reach, 152); near(fromTee[0]!.carry, 205);
    near(fromTee[1]!.reach, 221); near(fromTee[1]!.carry, 257);
  });
  it('gives no carry for a stream, whose width is not on the map', () => {
    near(fromTee[2]!.reach, 300);
    expect(fromTee[2]!.carry).toBeNull();
  });
  it('drops hazards he has passed', () => {
    const left = hazardsAhead(fakeSpot(270), one, course.features);
    expect(left.map((h) => h.kind)).toEqual(['water', 'bunker']);
    near(left[0]!.reach, 30);
  });
  it('skips easy carries only when space is short', () => {
    const h = (reach: number, carry: number) => ({ ...fromTee[1]!, reach, carry });
    const all = [h(30, 40), h(150, 160), h(200, 210)];
    expect(pickHazards(all, 3, 400)).toHaveLength(3);
    expect(pickHazards(all, 2, 400).map((x) => x.reach)).toEqual([150, 200]);
    // On a short approach the near ones are the ones to carry.
    expect(pickHazards(all, 2, 70).map((x) => x.reach)).toEqual([30, 150]);
    expect(pickHazards([h(30, 40), h(35, 45), h(200, 210)], 2, 400).map((x) => x.reach)).toEqual([30, 200]);
  });
  const water = (up1: number, up2: number, half: number): Feature => ({
    id: 'way/80', kind: 'water', lines: [],
    rings: [[fakeSpot(up1, -half), fakeSpot(up2, -half), fakeSpot(up2, half), fakeSpot(up1, half), fakeSpot(up1, -half)]],
  });
  it('measures the far side of a lake wider than the hole', () => {
    const [lake] = hazardsAhead(fakeSpot(0), one, [water(100, 200, 150)]);
    near(lake!.reach, 100);
    expect(lake!.carry).toBeGreaterThanOrEqual(199);
  });
  it('gives no carry for water that runs on past the green', () => {
    const [lake] = hazardsAhead(fakeSpot(0), one, [water(60, 500, 100)]);
    near(lake!.reach, 60);
    expect(lake!.carry).toBeNull();
  });
  it('ignores what is behind the tee', () => {
    expect(hazardsAhead(fakeSpot(0), one, [{ ...water(-35, -25, 10), kind: 'bunker' }])).toEqual([]);
  });
});

describe('GPS quality', () => {
  const fix = (accuracyM: number, at = 1000) => ({ ...fakeSpot(0), accuracyM, at });
  it('sorts good, rough, useless, old and missing', () => {
    expect(judgeGps(null, 1000).state).toBe('none');
    expect(judgeGps(fix(4), 1000)).toEqual({ state: 'good', yards: 4 });
    expect(judgeGps(fix(15), 1000)).toEqual({ state: 'rough', yards: 16, seconds: null });
    expect(judgeGps(fix(4), 31_000)).toMatchObject({ state: 'rough', seconds: 30 });
    expect(judgeGps(fix(50), 1000).state).toBe('useless');
    expect(judgeGps(fix(NaN), 1000).state).toBe('useless');
    expect(judgeGps(fix(4), 100_000).state).toBe('old');
  });
});
