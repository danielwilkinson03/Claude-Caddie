import { centroid, densify, distanceYards, lineLength, pointInRing, progress, projectionAt, YARDS_PER_METRE, type XY } from '../course/geo';
import { mainRing, type Course, type Feature } from '../course/osm';
import { isAccurate } from '../gps/gps';
import { scoreOf, shotsOn } from '../round/round';
import type { GpsFix, LatLon, Round, Shot } from '../types';
import type { Lie } from './baseline';

/** Where the shots on a hole were played from. Only for estimates: nothing here is shown as a distance. */

export interface Place {
  /** His flag spot, or else the middle of the green. */
  target: LatLon;
  /** The way the hole is played, from tee to green. */
  line: LatLon[] | null;
  features: Feature[];
}
export type FindPlace = (round: Round, hole: number) => Place | null;

function middleOf(green: Feature): LatLon | null {
  const p = projectionAt(green.rings[0]![0]!);
  const ring = mainRing(green, p.toXY);
  return ring && p.toLatLon(centroid(ring));
}

export function placeOn(course: Course | null, mark: LatLon | null, flag: LatLon | null, hole: number): Place | null {
  const mapped = course?.holes.find((h) => h.number === hole);
  const target = flag ?? (mapped?.green ? middleOf(mapped.green) : null) ?? mark;
  return target && { target, line: mapped?.line ?? null, features: course?.features ?? [] };
}

export interface Spot {
  yards: number;
  /** Null when neither the map nor he says. */
  lie: Lie | null;
  /** He showed it on the map, so it wasn't measured. */
  tapped: boolean;
}

/** Further than any hole, so the wrong course or a bad position. */
const TOO_FAR = 750;
/** A penalty shot replayed from this close to the first one is another tee shot. */
const SAME_TEE = 15;

/** Saves working through every shape on the course for every shot. No golf shape is this wide. */
const nearby = (at: LatLon, ring: LatLon[]) => Math.abs(ring[0]!.lat - at.lat) < 0.01 && Math.abs(ring[0]!.lon - at.lon) < 0.015;

const crosses = (path: XY[], ring: XY[]) => path.some((p) => pointInRing(p, ring));
const fairwayDrawn = new WeakMap<LatLon[], boolean>();
/** Whether the map shows this hole's own fairway. Many courses are only partly drawn. */
function hasFairway({ line, features }: Place): boolean {
  if (!line) return false;
  let drawn = fairwayDrawn.get(line);
  if (drawn === undefined) {
    const { toXY } = projectionAt(line[0]!);
    const path = densify(line.map(toXY), 20);
    drawn = features.some(
      (f) => f.kind === 'fairway' && f.rings.some((r) => nearby(line[0]!, r) && crosses(path, r.map(toXY))),
    );
    fairwayDrawn.set(line, drawn);
  }
  return drawn;
}

function lieOf(at: LatLon, place: Place): Lie | null {
  const { features } = place;
  const inside = (kind: Feature['kind']) => {
    const toXY = projectionAt(at).toXY;
    return features.some((f) => f.kind === kind && f.rings.some((r) => nearby(at, r) && pointInRing({ x: 0, y: 0 }, r.map(toXY))));
  };
  if (inside('bunker')) return 'sand';
  // Just on the green or the fringe is as good as fairway.
  if (inside('fairway') || inside('green')) return 'fairway';
  return hasFairway(place) ? 'rough' : null;
}

function teeYards(start: LatLon, { target, line }: Place): number {
  const straight = distanceYards(start, target);
  if (!line) return straight;
  const { toXY } = projectionAt(start);
  const path = line.map(toXY);
  // A dogleg plays longer than the straight line to its green.
  return Math.max(straight, (lineLength(path) - progress({ x: 0, y: 0 }, path)) * YARDS_PER_METRE);
}

const known = (shot: Shot): shot is Shot & { start: GpsFix } => !!shot.start && (shot.start.tapped || isAccurate(shot.start));

/** Every shot on the hole before the putts, or why they can't all be placed. */
export function spotsOn(round: Round, hole: number, place: Place | null): Spot[] | 'no-green' | 'no-position' {
  if (!place) return 'no-green';
  const par = round.holes.find((h) => h.number === hole)?.par ?? 4;
  const { fairway, penalties } = scoreOf(round, hole);
  let first: LatLon | null = null;
  const spots: Spot[] = [];
  for (const shot of shotsOn(round, hole)) {
    if (!known(shot)) return 'no-position';
    const { start } = shot;
    first ??= start;
    const before = spots.at(-1);
    const tee = !before || (before.lie === 'tee' && penalties > 0 && distanceYards(first, start) < SAME_TEE);
    const yards = tee ? teeYards(start, place) : distanceYards(start, place.target);
    if (yards > TOO_FAR) return 'no-position';
    let lie: Lie | null = tee ? 'tee' : lieOf(start, place);
    // His own word on where the drive finished beats the map.
    if (!tee && before.lie === 'tee' && par >= 4 && fairway) lie = fairway === 'hit' ? 'fairway' : lie === 'sand' ? 'sand' : 'rough';
    spots.push({ yards, lie, tapped: !!start.tapped });
  }
  return spots;
}
