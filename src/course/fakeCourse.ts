// A made-up course for tests and screenshots. It is not a real place: it sits in the middle of an ocean.
import { projectionAt } from './geo';
import type { LatLon } from './geo';
import type { SavedCourse } from './download';
import type { OsmElement } from './osm';

export const FAKE_ID = 'way/1';
export const FAKE_ORIGIN: LatLon = { lat: 30, lon: -40 };
const YARD = 0.9144;

/** A point `up` yards towards the green and `right` yards to the right of hole 1's tee. */
export function fakeSpot(up: number, right = 0): LatLon {
  return projectionAt(FAKE_ORIGIN).toLatLon({ x: right * YARD, y: up * YARD });
}

const oval = (up: number, right: number, halfUp: number, halfRight: number): LatLon[] => {
  const points = Array.from({ length: 36 }, (_, i) => {
    const a = (i / 36) * 2 * Math.PI;
    return fakeSpot(up + halfUp * Math.cos(a), right + halfRight * Math.sin(a));
  });
  return [...points, points[0]!];
};
const box = (up1: number, right1: number, up2: number, right2: number): LatLon[] => [
  fakeSpot(up1, right1),
  fakeSpot(up2, right1),
  fakeSpot(up2, right2),
  fakeSpot(up1, right2),
  fakeSpot(up1, right1),
];
let nextId = 1;
const way = (tags: Record<string, string>, geometry: (LatLon | null)[]): OsmElement => ({ type: 'way', id: nextId++, tags, geometry });

const elements: OsmElement[] = [
  way({ leisure: 'golf_course', name: 'Example Links' }, box(-100, -150, 700, 550)),
  // Hole 1: 400 yards straight, bunkers short left, a stream, a pond on the right.
  way({ golf: 'hole', ref: '1', par: '4', handicap: '7' }, [fakeSpot(0), fakeSpot(400)]),
  way({ golf: 'tee' }, box(-6, -5, 6, 5)),
  way({ golf: 'fairway' }, oval(230, 0, 130, 20)),
  way({ golf: 'green' }, oval(400, 0, 15, 12)),
  way({ golf: 'bunker' }, box(220, -30, 240, -18)),
  way({ golf: 'bunker' }, box(245, -30, 255, -18)),
  way({ golf: 'bunker' }, box(375, 12, 385, 22)),
  way({ waterway: 'stream' }, [fakeSpot(300, -80), fakeSpot(300, 80)]),
  way({ natural: 'water' }, box(150, 25, 200, 45)),
  // Hole 2: par 3 drawn from green to tee, which happens on real maps.
  way({ golf: 'hole', ref: '2', par: '3' }, [fakeSpot(240, 200), fakeSpot(400, 200)]),
  way({ golf: 'green' }, oval(240, 200, 12, 14)),
  // Hole 3: on the map, but nobody has drawn its green.
  way({ golf: 'hole', ref: '3', par: '5' }, [fakeSpot(0, 400), fakeSpot(250, 420), fakeSpot(520, 380)]),
];

export const fakeCourse: SavedCourse = { format: 1, id: FAKE_ID, name: 'Example Links', downloadedAt: 0, elements };
