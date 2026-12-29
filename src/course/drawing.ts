// Holes Daniel placed on the aerial photo, for courses the map doesn't have. They become ordinary holes here, so
// everything else in the app works on them without knowing. Anything the map does have comes first.

import type { CourseDrawing, LatLon, PlacedHole } from '../types';
import { centroid, distanceMetres, projectionAt } from './geo';
import { listed, parFromLength } from './osm';
import type { Course, CourseHole, Feature } from './osm';

const notChecked = (holes: number[]) =>
  `${listed(holes).replace('h', 'H')} ${holes.length === 1 ? 'was' : 'were'} placed for you and not checked yet. Open Set up holes on the photo to check.`;
const FROM_PHOTO = 'Placed on an aerial photo, so distances can be a few yards off.';

const closed = (edge: LatLon[]) => [...edge, edge[0]!];

export function middleOf(edge: LatLon[]): LatLon {
  const flat = projectionAt(edge[0]!);
  return flat.toLatLon(centroid(closed(edge).map(flat.toXY)));
}

/** From the tee, round each corner, to the middle of the green. */
export const lineOf = (tee: LatLon, hole: Pick<PlacedHole, 'bends' | 'green'>): LatLon[] => [tee, ...hole.bends, middleOf(hole.green)];

/** The map's own line for a hole, finishing on the green he placed. Some are drawn from the green back to the tee. */
export function finishOn(line: LatLon[], green: LatLon[]): LatLon[] {
  const middle = middleOf(green);
  const backwards = distanceMetres(line[0]!, middle) < distanceMetres(line.at(-1)!, middle);
  return [...(backwards ? [...line].reverse() : line).slice(0, -1), middle];
}

/**
 * What a hole of one of the map's courses is placed under. A nine and its "all 18 holes" are the same ground, so they
 * share. Each other loop keeps its own.
 */
export function placeKey(courseId: string, hole: number): string {
  const loop = courseId.split('#')[1];
  return !loop || loop === '18' ? String(hole) : `${loop}/${hole}`;
}

/** An id like the map's own, but negative, and different for every hole on every property. */
function idOf(propertyId: string, key: string): number {
  const [type, id] = propertyId.split('/');
  // A hole on a named loop gets a number from its whole name, so that placing others never changes it.
  const number = /^\d+$/.test(key) ? Number(key) : 100 + [...key].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 499_801, 7);
  return -(Number(id) * 1_000_000 + (type === 'relation' ? 500_000 : 0) + number);
}

const greenFeature = (key: string, placed: PlacedHole): Feature => ({ id: `placed/green/${key}`, kind: 'green', rings: [closed(placed.green)], lines: [] });

/** Which holes of the property each course is made of, by the last part of its id. */
function loopsOf(count: NonNullable<CourseDrawing['count']>): { suffix: string; title: string; holes: number[] }[] {
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const [a, b, c] = [run(1, 9), run(10, 18), run(19, 27)];
  if (count === 9) return [{ suffix: '', title: '', holes: a }, { suffix: '#twice', title: ': twice round', holes: [...a, ...a] }];
  if (count === 18) return [{ suffix: '', title: '', holes: run(1, 18) }];
  if (count === 36) return [{ suffix: '#1-18', title: ': holes 1–18', holes: run(1, 18) }, { suffix: '#19-36', title: ': holes 19–36', holes: run(19, 36) }];
  return [
    { suffix: '#1-18', title: ': holes 1–18', holes: [...a, ...b] },
    { suffix: '#10-27', title: ': holes 10–27', holes: [...b, ...c] },
    { suffix: '#19-9', title: ': holes 19–27, then 1–9', holes: [...c, ...a] },
  ];
}

/** `courses` are the map's own, and `features` everything on the map that isn't a hole. */
export function withDrawing(id: string, name: string, courses: Course[], features: Feature[], drawing: CourseDrawing): Course[] {
  const hazards = drawing.hazards.map((h): Feature => ({ id: `placed/${h.kind}/${h.id}`, kind: h.kind, rings: [closed(h.edge)], lines: [] }));
  const all = [...features, ...Object.entries(drawing.holes).map(([key, placed]) => greenFeature(key, placed)), ...hazards];

  const fill = (hole: CourseHole, key: string): CourseHole => {
    const placed = drawing.holes[key];
    if (!placed || (hole.line && hole.green)) return hole;
    const green = greenFeature(key, placed);
    const from = { fromPhoto: true, ...(placed.unchecked && { unchecked: true }) };
    // The map's own line stays, but has to finish on the green he placed.
    if (hole.line) return { ...hole, line: finishOn(hole.line, placed.green), green, ...from };
    if (!placed.tee) return hole;
    const line = lineOf(placed.tee, placed);
    return { ...hole, wayId: idOf(id, key), line, green, par: parFromLength(line), parKnown: false, ...from };
  };
  const finish = (course: Course): Course => {
    const unchecked = course.holes.filter((h) => h.unchecked).map((h) => h.number);
    const notices = [...(course.holes.some((h) => h.fromPhoto) ? [FROM_PHOTO] : []), ...(unchecked.length ? [notChecked(unchecked)] : [])];
    return { ...course, features: all, notices: [...course.notices, ...notices] };
  };

  if (drawing.count === null) return courses.map((c) => finish({ ...c, holes: c.holes.map((h) => fill(h, placeKey(c.id, h.number))) }));

  const mine = loopsOf(drawing.count).map(({ suffix, title, holes }) => {
    const known = courses.find((c) => c.id === id + suffix);
    return finish({
      id: id + suffix,
      name: name + title,
      features,
      notices: [],
      holes: holes.map((on, i) => {
        const blank: CourseHole = { number: i + 1, wayId: null, par: 4, parKnown: false, line: null, green: null };
        // His own work stays as it is if the map gains the hole later, and the map fills in what he left out.
        const placed = fill(blank, String(on));
        return placed.line ? placed : (known?.holes.find((h) => h.number === i + 1 && h.line) ?? blank);
      }),
    });
  });
  return [...mine, ...courses.filter((c) => !mine.some((m) => m.id === c.id))];
}
