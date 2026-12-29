// Turns the map so the hole plays up the screen, and zooms to what is left to play.

import { centroid, dist, lineLength, nearestOnLine, projectionAt } from './geo';
import type { LatLon, Projection, XY } from './geo';
import { mainRing } from './osm';
import type { Course, Feature } from './osm';

const MARGIN_PX = 26;

/** How much of each side of the picture is covered, so the hole is kept clear of it. */
export interface Covered {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
const NOTHING: Covered = { top: 0, right: 0, bottom: 0, left: 0 };

/** Never zoom in closer than this many metres top to bottom. */
const MIN_SPAN_M = 60;

export interface CourseView {
  toScreen(p: LatLon): XY;
  toMap(p: XY): LatLon;
  /** Pixels per metre. */
  scale: number;
  shows(f: Feature): boolean;
}

export interface HoleView extends CourseView {
  greenCenter: LatLon | null;
}

/** Part of a line from `along` metres to its end. */
function rest(line: XY[], along: number): XY[] {
  const out: XY[] = [];
  let travelled = 0;
  for (let i = 1; i < line.length; i++) {
    const len = dist(line[i - 1]!, line[i]!);
    if (travelled + len > along) {
      if (!out.length && len > 0) {
        const t = Math.max(0, along - travelled) / len;
        out.push({ x: line[i - 1]!.x + (line[i]!.x - line[i - 1]!.x) * t, y: line[i - 1]!.y + (line[i]!.y - line[i - 1]!.y) * t });
      }
      out.push(line[i]!);
    }
    travelled += len;
  }
  return out.length ? out : [line[line.length - 1]!];
}

/** Something further than this from the hole is a stray reading, and would shrink the hole to a dot. */
const STRAY_M = 150;

/** `also` holds places that must be in the picture too, such as where shots finished. `mark` is the green's middle when he marked it himself. */
export function fitHole(
  line: LatLon[], green: Feature | null, me: LatLon | null, w: number, h: number, also: LatLon[] = [],
  mark: LatLon | null = null, covered: Covered = NOTHING,
): HoleView {
  const flat = projectionAt(line[0]!);
  const xy = line.map(flat.toXY);
  const ring = green && mainRing(green, flat.toXY);
  const middle = ring ? centroid(ring) : mark && flat.toXY(mark);
  const end = middle ?? xy[xy.length - 1]!;
  const mine = me && flat.toXY(me);
  const start = mine ?? xy[0]!;

  // Up is from him to the green, except on or beside the green, where the hole's own direction stays put.
  const from = dist(start, end) > 40 ? start : xy[0]!;
  const span = dist(from, end) || 1;
  const up = { x: (end.x - from.x) / span, y: (end.y - from.y) / span };

  const along = mine ? Math.min(nearestOnLine(mine, xy).along, Math.max(0, lineLength(xy) - 1)) : 0;
  const extra = also.map(flat.toXY).filter((p) => nearestOnLine(p, xy).away <= STRAY_M);
  return { ...frame(flat, up, [start, end, ...rest(xy, along), ...(ring ?? []), ...extra], w, h, covered), greenCenter: middle && flat.toLatLon(middle) };
}

/** One green up close, with the direction `facing` (degrees from north) pointing up the screen. */
export function fitGreen(ring: LatLon[], facing: number, w: number, h: number): CourseView {
  const flat = projectionAt(ring[0]!);
  const a = (facing * Math.PI) / 180;
  return frame(flat, { x: Math.sin(a), y: Math.cos(a) }, ring.map(flat.toXY), w, h, NOTHING, 10);
}

/** The whole course with north at the top, so it matches a road map. */
export function fitCourse(course: Course, w: number, h: number): CourseView {
  const points = course.holes.flatMap((hole) => [...(hole.line ?? []), ...(hole.green?.rings.flat() ?? [])]);
  const flat = projectionAt(points[0] ?? { lat: 0, lon: 0 });
  return frame(flat, { x: 0, y: 1 }, points.length ? points.map(flat.toXY) : [{ x: 0, y: 0 }], w, h);
}

/** Zooms so that all of `points` fit, with the direction `up` pointing up the screen. */
function frame(flat: Projection, up: XY, points: XY[], w: number, h: number, covered = NOTHING, minSpan = MIN_SPAN_M): CourseView {
  const turn = (p: XY): XY => ({ x: p.x * up.y - p.y * up.x, y: -(p.x * up.x + p.y * up.y) });
  const show = points.map(turn);
  const min = { x: Math.min(...show.map((p) => p.x)), y: Math.min(...show.map((p) => p.y)) };
  const max = { x: Math.max(...show.map((p) => p.x)), y: Math.max(...show.map((p) => p.y)) };
  const clear = { w: w - covered.left - covered.right, h: h - covered.top - covered.bottom };
  const center = { x: covered.left + clear.w / 2, y: covered.top + clear.h / 2 };
  const scale = Math.min(
    Math.max(1, clear.w - 2 * MARGIN_PX) / Math.max(max.x - min.x, minSpan / 2),
    Math.max(1, clear.h - 2 * MARGIN_PX) / Math.max(max.y - min.y, minSpan),
  );
  return look(flat, up, { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 }, center, scale, w, h);
}

/** North up, with `middle` in the middle of the picture. For a map he moves around himself. */
export function freeView(middle: LatLon, scale: number, w: number, h: number): CourseView {
  return look(projectionAt(middle), { x: 0, y: 1 }, { x: 0, y: 0 }, { x: w / 2, y: h / 2 }, scale, w, h);
}

/** `mid` is the turned point that goes at `center` on the screen. */
function look(flat: Projection, up: XY, mid: XY, center: XY, scale: number, w: number, h: number): CourseView {
  const turn = (p: XY): XY => ({ x: p.x * up.y - p.y * up.x, y: -(p.x * up.x + p.y * up.y) });
  const place = (p: XY): XY => {
    const t = turn(p);
    return { x: center.x + (t.x - mid.x) * scale, y: center.y + (t.y - mid.y) * scale };
  };
  return {
    scale,
    toScreen: (p) => place(flat.toXY(p)),
    toMap: (p) => {
      const t = { x: (p.x - center.x) / scale + mid.x, y: (p.y - center.y) / scale + mid.y };
      return flat.toLatLon({ x: t.x * up.y - t.y * up.x, y: -t.x * up.x - t.y * up.y });
    },
    shows: (f) => {
      const p = [...f.rings, ...f.lines].flat().map((q) => place(flat.toXY(q)));
      return (
        Math.max(...p.map((q) => q.x)) > 0 && Math.min(...p.map((q) => q.x)) < w &&
        Math.max(...p.map((q) => q.y)) > 0 && Math.min(...p.map((q) => q.y)) < h
      );
    },
  };
}
