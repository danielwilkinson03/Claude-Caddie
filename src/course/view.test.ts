import { describe, expect, it } from 'vitest';
import { FAKE_ID, fakeCourse, fakeSpot } from './fakeCourse';
import { distanceYards } from './geo';
import { parseCourses } from './osm';
import { fitHole } from './view';

const one = parseCourses(FAKE_ID, 'Example', fakeCourse.elements)[0]!.holes[0]!;

describe('the hole on screen', () => {
  for (const [name, me] of [['from the tee', null], ['from the side', fakeSpot(200, 90)], ['beside the green', fakeSpot(392, 14)]] as const) {
    it(`keeps the green and golfer in view ${name}`, () => {
      const v = fitHole(one.line!, one.green, me, 280, 340);
      for (const p of [me ?? fakeSpot(0), ...one.green!.rings[0]!]) {
        const { x, y } = v.toScreen(p);
        expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(280);
        expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(340);
      }
    });
    it(`turns a tap back into the same place ${name}`, () => {
      const v = fitHole(one.line!, one.green, me, 280, 340);
      const spot = fakeSpot(250, -12);
      expect(distanceYards(v.toMap(v.toScreen(spot)), spot)).toBeLessThan(0.1);
    });
  }
  it('plays up the screen with right on the right', () => {
    const v = fitHole(one.line!, one.green, null, 280, 340);
    expect(v.toScreen(fakeSpot(400)).y).toBeLessThan(v.toScreen(fakeSpot(0)).y);
    expect(v.toScreen(fakeSpot(200, 20)).x).toBeGreaterThan(v.toScreen(fakeSpot(200, -20)).x);
  });
});
