// Turns raw OpenStreetMap elements into holes, greens and hazards.
// The raw elements are what gets saved on the phone, so improving this file
// improves courses that are already downloaded, with no data migration.

import { centroid, densify, dist, lineLength, nearestOnLine, pointInRing, projectionAt, YARDS_PER_METRE } from './geo';
import type { LatLon, XY } from './geo';

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  tags?: Record<string, string>;
  bounds?: { minlat: number; minlon: number; maxlat: number; maxlon: number };
  center?: LatLon;
  /** Points outside the requested area arrive as null. */
  geometry?: (LatLon | null)[];
  members?: { type: string; ref: number; role: string; geometry?: (LatLon | null)[] }[];
}

export type FeatureKind = 'green' | 'tee' | 'fairway' | 'bunker' | 'water';

export interface Feature {
  id: string;
  kind: FeatureKind;
  /** Complete outlines. */
  rings: LatLon[][];
  /** Streams, shorelines, and outlines that run off the edge of the download. */
  lines: LatLon[][];
}

export interface CourseHole {
  number: number;
  /** The map's own id for this hole, the same in every version of the course. Null when it isn't on the map. */
  wayId: number | null;
  par: number;
  /** False when the map had no par and it was worked out from the hole's length. */
  parKnown: boolean;
  strokeIndex?: number;
  /** Playing line from tee to green. Null when the hole isn't on the map at all. */
  line: LatLon[] | null;
  green: Feature | null;
  /** He placed its tee or green on the aerial photo, so distances can be a few yards off. */
  fromPhoto?: boolean;
  /** It was placed for him, and he hasn't said it's right yet. */
  unchecked?: boolean;
}

export interface Course {
  id: string;
  name: string;
  holes: CourseHole[];
  features: Feature[];
  /** Doubts about how the map was read, in plain English. `warningsFor` in notes.ts adds what is missing from it. */
  notices: string[];
}

const WATERWAYS = new Set(['stream', 'river', 'ditch', 'drain', 'canal']);
const GREEN_MATCH_M = 25;

function kindOf(tags: Record<string, string>): FeatureKind | null {
  switch (tags.golf) {
    case 'green':
    case 'tee':
    case 'fairway':
    case 'bunker':
      return tags.golf;
    case 'water_hazard':
    case 'lateral_water_hazard':
      return 'water';
  }
  // A shape tagged as both green and fairway doesn't say where the green is, so it can't give a green distance.
  if (tags.golf?.split(';').includes('fairway')) return 'fairway';
  if (tags.golf) return null;
  if (tags.tunnel && tags.tunnel !== 'no') return null;
  if (tags.natural === 'water' || tags.natural === 'coastline') return 'water';
  if (tags.waterway && WATERWAYS.has(tags.waterway)) return 'water';
  return null;
}

const same = (a: LatLon, b: LatLon) => a.lat === b.lat && a.lon === b.lon;
const isClosed = (l: LatLon[]) => l.length >= 4 && same(l[0]!, l[l.length - 1]!);

/** Splits a line wherever the download cut it off. */
function pieces(geometry: (LatLon | null)[] | undefined): LatLon[][] {
  const out: LatLon[][] = [];
  let run: LatLon[] = [];
  for (const p of geometry ?? []) {
    if (p) run.push({ lat: p.lat, lon: p.lon });
    else {
      if (run.length > 1) out.push(run);
      run = [];
    }
  }
  if (run.length > 1) out.push(run);
  return out;
}

/** Joins line pieces that share end points, so an outline drawn in parts becomes one ring. */
function join(parts: LatLon[][]): LatLon[][] {
  const open = parts.filter((p) => !isClosed(p)).map((p) => [...p]);
  const done = parts.filter(isClosed);
  while (open.length) {
    let line = open.pop()!;
    let grew = true;
    while (grew && !isClosed(line)) {
      grew = false;
      for (let i = 0; i < open.length; i++) {
        const o = open[i]!;
        const end = line[line.length - 1]!;
        if (same(end, o[0]!)) line = [...line, ...o.slice(1)];
        else if (same(end, o[o.length - 1]!)) line = [...line, ...o.slice(0, -1).reverse()];
        else if (same(line[0]!, o[o.length - 1]!)) line = [...o, ...line.slice(1)];
        else if (same(line[0]!, o[0]!)) line = [...o.slice(1).reverse(), ...line];
        else continue;
        open.splice(i, 1);
        grew = true;
        break;
      }
    }
    done.push(line);
  }
  return done;
}

function outline(e: OsmElement): { rings: LatLon[][]; lines: LatLon[][] } {
  const isLine = e.tags?.natural === 'coastline' || !!e.tags?.waterway;
  const parts =
    e.type === 'relation'
      ? join((e.members ?? []).filter((m) => m.type === 'way' && m.role !== 'inner').flatMap((m) => pieces(m.geometry)))
      : pieces(e.geometry);
  // A coastline that closes on itself surrounds land, so it is never filled in as water.
  if (isLine) return { rings: [], lines: parts };
  return { rings: parts.filter(isClosed), lines: parts.filter((p) => !isClosed(p)) };
}

interface RawHole {
  osmId: number;
  number: number;
  group: string;
  par: number | null;
  strokeIndex?: number;
  line: LatLon[];
  green: Feature | null;
}

/** Reads "7", "Blue 7", "B7", "7B" or "1;10" into hole numbers and the nine they belong to. */
export function readHoleRef(ref: string | undefined): { number: number; group: string }[] {
  const out: { number: number; group: string }[] = [];
  for (const part of ref?.split(/[;/,]/) ?? []) {
    const m = part.trim().match(/^(\D*?)[\s\-#]*(\d{1,2})[\s\-]*(\D*)$/);
    const number = Number(m?.[2]);
    if (!m || number < 1 || number > 36) return [];
    out.push({ number, group: (m[1] || m[3] || '').replace(/\b(hole|no\.?)\b/gi, '').trim() });
  }
  return out;
}

function wholeNumber(text: string | undefined, min: number, max: number): number | undefined {
  const n = Number(text);
  return text && Number.isInteger(n) && n >= min && n <= max ? n : undefined;
}

export function parFromLength(line: LatLon[]): number {
  const p = projectionAt(line[0]!);
  const yards = lineLength(line.map(p.toXY)) * YARDS_PER_METRE;
  return yards < 240 ? 3 : yards < 475 ? 4 : 5;
}

/**
 * Finds the green a hole finishes on, and flips the hole if it was drawn from green to tee.
 * `taken` greens have another hole ending on them, so ending merely near one proves nothing.
 */
function matchGreen(line: LatLon[], greens: Feature[], taken: Set<Feature>): { line: LatLon[]; green: Feature | null } {
  const p = projectionAt(line[0]!);
  const gap = (point: LatLon, g: Feature) =>
    Math.min(
      ...g.rings.map((r) => {
        const ring = r.map(p.toXY);
        const at = p.toXY(point);
        return pointInRing(at, ring) ? 0 : nearestOnLine(at, ring).away;
      }),
    );
  const closest = (point: LatLon, from: Feature[]) =>
    from.reduce<{ g: Feature | null; d: number }>(
      (best, g) => {
        const d = gap(point, g);
        return d < best.d ? { g, d } : best;
      },
      { g: null, d: Infinity },
    );
  const end = closest(line[line.length - 1]!, greens);
  if (end.d === 0) return { line, green: end.g };
  const start = closest(line[0]!, greens);
  if (start.d === 0) return { line: [...line].reverse(), green: start.g };
  const near = closest(line[line.length - 1]!, greens.filter((g) => !taken.has(g)));
  return { line, green: near.d <= GREEN_MATCH_M ? near.g : null };
}

/** Greens that some hole's line finishes inside. */
function greensInUse(lines: LatLon[][], greens: Feature[]): Set<Feature> {
  const used = new Set<Feature>();
  for (const line of lines) {
    const p = projectionAt(line[line.length - 1]!);
    for (const g of greens) if (g.rings.some((r) => pointInRing({ x: 0, y: 0 }, r.map(p.toXY)))) used.add(g);
  }
  return used;
}

/**
 * Splits holes that share numbers (two courses on one property, not labelled on the map)
 * by walking from each green to the closest next tee.
 */
function chain(holes: RawHole[]): RawHole[][] {
  const byNumber = new Map<number, RawHole[]>();
  for (const h of holes) byNumber.set(h.number, [...(byNumber.get(h.number) ?? []), h]);
  const numbers = [...byNumber.keys()].sort((a, b) => a - b);
  const p = projectionAt(holes[0]!.line[0]!);
  const loops: RawHole[][] = byNumber.get(numbers[0]!)!.map((h) => [h]);
  for (const n of numbers.slice(1)) {
    const next = [...byNumber.get(n)!];
    const pairs = loops
      .flatMap((loop) => {
        const last = loop[loop.length - 1]!.line;
        return next.map((h) => ({ loop, h, d: dist(p.toXY(last[last.length - 1]!), p.toXY(h.line[0]!)) }));
      })
      .sort((a, b) => a.d - b.d);
    const usedLoops = new Set<RawHole[]>();
    const usedHoles = new Set<RawHole>();
    for (const { loop, h } of pairs) {
      if (usedLoops.has(loop) || usedHoles.has(h)) continue;
      loop.push(h);
      usedLoops.add(loop);
      usedHoles.add(h);
    }
    for (const h of next) if (!usedHoles.has(h)) loops.push([h]);
  }
  return loops;
}

export const listed = (n: number[]) => (n.length === 1 ? `hole ${n[0]!}` : `holes ${n.slice(0, -1).join(', ')} and ${n[n.length - 1]!}`);

function buildCourse(id: string, name: string, raw: RawHole[], features: Feature[], notices: string[], length?: 9 | 18): Course {
  const byNumber = new Map(raw.map((h) => [h.number, h]));
  const count = Math.max(...byNumber.keys()) > 9 ? 18 : (length ?? 9);
  const holes: CourseHole[] = [];
  for (let number = 1; number <= count; number++) {
    const h = byNumber.get(number);
    holes.push({
      number,
      wayId: h?.osmId ?? null,
      par: h ? (h.par ?? parFromLength(h.line)) : 4,
      parKnown: !!h?.par,
      strokeIndex: h?.strokeIndex,
      line: h?.line ?? null,
      green: h?.green ?? null,
    });
  }
  return { id, name, holes, features, notices };
}

/** What is missing from the map or guessed, in plain English. */
export function gaps(holes: CourseHole[], features: Feature[], greenMarked: (hole: number) => boolean = () => false): string[] {
  const numbers = (test: (h: CourseHole) => boolean) => holes.filter(test).map((h) => h.number);
  const all: string[] = [];
  const noLine = numbers((h) => !h.line);
  const noGreen = numbers((h) => !!h.line && !h.green && !greenMarked(h.number));
  const noPar = numbers((h) => !h.parKnown);
  if (noLine.length) all.push(`No map for ${listed(noLine)}.`);
  if (noGreen.length) all.push(`No green distances for ${listed(noGreen)}.`);
  if (noPar.length === holes.length) all.push('Par is a guess on every hole. Check it against the scorecard.');
  else if (noPar.length) all.push(`Par is a guess on ${listed(noPar)}. Check it against the scorecard.`);
  if (!features.some((f) => f.kind === 'bunker' || f.kind === 'water')) all.push('No bunkers or water are on the map for this course.');
  return all;
}

/** The outline of the whole property. Empty when the map has none. */
export function boundaryOf(id: string, elements: OsmElement[]): LatLon[][] {
  const boundary = elements.find((e) => `${e.type}/${e.id}` === id);
  return boundary ? outline(boundary).rings : [];
}

/** Greens, tees, sand and water, and which named course each hole belongs to. */
export function readFeatures(elements: OsmElement[]): { features: Feature[]; loopNames: Map<number, string> } {
  const features: Feature[] = [];
  const loopNames = new Map<number, string>();
  const seen = new Set<string>();
  for (const e of elements) {
    const key = `${e.type}/${e.id}`;
    if (seen.has(key) || !e.tags) continue;
    seen.add(key);
    if (e.type === 'relation' && e.tags.golf === 'course') {
      for (const m of e.members ?? []) if (m.type === 'way' && e.tags.name) loopNames.set(m.ref, e.tags.name);
      continue;
    }
    const kind = kindOf(e.tags);
    if (!kind) continue;
    const shape = outline(e);
    if (shape.rings.length || shape.lines.length) features.push({ id: key, kind, ...shape });
  }
  return { features, loopNames };
}

/** Every way the saved map can be played: usually one course, more when a property has several. None when no holes are drawn. */
export function parseCourses(id: string, name: string, elements: OsmElement[]): Course[] {
  const boundary = elements.find((e) => `${e.type}/${e.id}` === id);
  const area = boundaryOf(id, elements);
  const { features, loopNames } = readFeatures(elements);
  const greens = features.filter((f) => f.kind === 'green' && f.rings.length);

  const raw: RawHole[] = [];
  const seenHoles = new Set<number>();
  const drawnHoles: { e: OsmElement; refs: { number: number; group: string }[]; line: LatLon[] }[] = [];
  for (const e of elements) {
    if (e.type !== 'way' || e.tags?.golf !== 'hole' || seenHoles.has(e.id)) continue;
    seenHoles.add(e.id);
    const refs = readHoleRef(e.tags.ref);
    const drawn = pieces(e.geometry);
    if (!refs.length || drawn.length !== 1) continue;
    if (area.length) {
      const p = projectionAt(drawn[0]![0]!);
      const rings = area.map((r) => r.map(p.toXY));
      const points = densify(drawn[0]!.map(p.toXY), 10);
      const inside = points.filter((q) => rings.some((r) => pointInRing(q, r))).length;
      if (inside * 2 < points.length) continue;
    }
    drawnHoles.push({ e, refs, line: drawn[0]! });
  }
  const taken = greensInUse(drawnHoles.map((h) => h.line), greens);
  for (const { e, refs, line } of drawnHoles) {
    const tags = e.tags!;
    const matched = matchGreen(line, greens, taken);
    for (const ref of refs)
      raw.push({
        osmId: e.id,
        number: ref.number,
        group: loopNames.get(e.id) ?? tags['golf:course:name'] ?? ref.group,
        par: wholeNumber(tags.par, 3, 7) ?? null,
        strokeIndex: wholeNumber(tags['handicap:men'] ?? tags.handicap, 1, 18),
        ...matched,
      });
  }
  if (!raw.length) return [];

  const groups = new Map<string, RawHole[]>();
  for (const h of raw) groups.set(h.group, [...(groups.get(h.group) ?? []), h]);
  splitLongNumbering(groups);
  const loops: { label: string; holes: RawHole[]; guessed: boolean }[] = [];
  for (const [label, holes] of groups) {
    const clash = new Set(holes.map((h) => h.number)).size < holes.length;
    if (!clash) loops.push({ label, holes, guessed: false });
    else
      chain(holes)
        .sort((a, b) => b.length - a.length || a[0]!.osmId - b[0]!.osmId)
        .forEach((c) => loops.push({ label: `${label} from tee ${c[0]!.osmId}`.trim(), holes: c, guessed: true }));
  }

  if (loops.length === 1 && !loops[0]!.guessed) {
    const { holes } = loops[0]!;
    const says = boundary?.tags?.['golf:course'] ?? boundary?.tags?.holes ?? '';
    const length = /^18/.test(says) ? 18 : 9;
    const only = buildCourse(id, name, holes, features, [], length);
    if (only.holes.length === 18 || /^9/.test(says)) return [only];
    // The map can't say whether this is a nine-hole course or half of an eighteen, so Daniel picks.
    return [only, buildCourse(`${id}#18`, `${name}: all 18 holes`, holes, features, [], 18)];
  }
  const out: Course[] = [];
  let letter = 0;
  const named = loops.map((l) => ({
    ...l,
    // The id keeps the map's own hole number, so a saved round still opens the right loop later.
    suffix: l.guessed ? String(l.holes[0]!.osmId) : l.label || 'main',
    title: l.guessed ? `Course ${String.fromCharCode(65 + letter++)}` : l.label || 'Main course',
  }));
  const guess = 'This property has holes that share numbers, so the app worked out which belong together. Check the map on each hole.';
  const add = (suffix: string, title: string, holes: RawHole[], guessed: boolean) =>
    out.push(buildCourse(`${id}#${suffix}`, `${name}: ${title}`, holes, features, guessed ? [guess] : []));
  const numbered = (l: (typeof named)[number], test: (n: number) => boolean) => l.holes.every((h) => test(h.number));
  const fronts = named.filter((l) => numbered(l, (n) => n <= 9));
  const backs = named.filter((l) => numbered(l, (n) => n > 9));
  // A labelled back nine keeps its own numbers, so it goes straight after any front nine.
  for (const a of fronts)
    for (const b of backs) add(`${a.suffix}+${b.suffix}`, `${a.title} + ${b.title}`, [...a.holes, ...b.holes], a.guessed || b.guessed);
  for (const l of named) if (!fronts.length || !backs.includes(l)) add(l.suffix, l.title, l.holes, l.guessed);
  // Any two nines numbered 1 to 9 make an eighteen. A nine with most of its holes drawn still counts.
  const nines = fronts.filter((l) => l.holes.length >= 5);
  for (const a of nines)
    for (const b of nines) {
      if (a === b) continue;
      const front = a.holes.map((h) => ({ ...h, strokeIndex: undefined }));
      const back = b.holes.map((h) => ({ ...h, number: h.number + 9, strokeIndex: undefined }));
      add(`${a.suffix}+${b.suffix}`, `${a.title} + ${b.title}`, [...front, ...back], a.guessed || b.guessed);
    }
  return out;
}

/** 27 holes numbered straight through become three nines, and 36 become two eighteens. */
function splitLongNumbering(groups: Map<string, RawHole[]>) {
  for (const [label, holes] of [...groups]) {
    const top = Math.max(...holes.map((h) => h.number));
    if (top <= 18) continue;
    const size = top <= 27 ? 9 : 18;
    groups.delete(label);
    for (const h of holes) {
      const start = Math.floor((h.number - 1) / size) * size;
      const part = `${label} ${start + 1}-${start + size}`.trim();
      groups.set(part, [...(groups.get(part) ?? []), { ...h, number: h.number - start }]);
    }
  }
}

/** The biggest outline of a feature, in flat coordinates. */
export function mainRing(f: Feature, toXY: (p: LatLon) => XY): XY[] | null {
  let best: XY[] | null = null;
  let bestArea = -1;
  for (const r of f.rings) {
    const ring = r.map(toXY);
    const c = centroid(ring);
    let a = 0;
    for (let i = 1; i < ring.length; i++)
      a += (ring[i - 1]!.x - c.x) * (ring[i]!.y - c.y) - (ring[i]!.x - c.x) * (ring[i - 1]!.y - c.y);
    if (Math.abs(a) > bestArea) {
      bestArea = Math.abs(a);
      best = ring;
    }
  }
  return best;
}
