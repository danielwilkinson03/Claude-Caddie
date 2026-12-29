import type { GpsFix, LatLon } from '../types';
import { judgeGps, markedGreen, measureHole } from './distances';
import { distanceYards } from './geo';
import type { GreenDistances, Hazard, HoleDistances } from './distances';
import { getNotes, markOf } from './notes';
import { getCourse } from './saved';
import { getTilt } from './slopes';
import { describeTilt, facingGreen } from './tools';
import { greenMiddle } from './plan';

export interface HoleDistancesForClaude {
  frontYards: number | null;
  centerYards: number | null;
  backYards: number | null;
  /** To where he put the flag himself. Left out when he hasn't. */
  flagSpotYards?: number;
  /** Overall fall of the green in words, as seen from where he stands. Left out when it isn't known. */
  greenSlope?: string;
  hazards: { name: string; reachYards: number; clearYards: number | null }[];
  /** Why something is missing or uncertain, in plain English. */
  note: string | null;
}

export function hazardName(h: Hazard): string {
  const what = h.kind === 'water' ? 'Water' : h.count > 1 ? `${h.count} bunkers` : 'Bunker';
  return `${what} ${h.side}`;
}

const unmapped = (green: GreenDistances | null): HoleDistances => ({ away: !green, green, hazards: [] });

/** Measured distances for Claude to use in its answers. Null when there is neither a map of the hole nor a green he marked. */
export async function holeDistances(
  courseId: string,
  hole: number,
  position: GpsFix,
  now = Date.now(),
  flag: LatLon | null = null,
): Promise<HoleDistancesForClaude | null> {
  const course = getCourse(courseId);
  const info = course?.holes.find((h) => h.number === hole);
  const mark = markOf(getNotes(courseId), hole);
  const mapped = !!course && !!info?.line;
  if (!mapped && !mark) return null;
  const nothing = { frontYards: null, centerYards: null, backYards: null, hazards: [] };
  const gps = judgeGps(position, now);
  if (gps.state !== 'good' && gps.state !== 'rough')
    return { ...nothing, note: 'GPS is not good enough to measure from right now.' };
  const m = mapped ? measureHole(position, course, info, mark) : unmapped(markedGreen(position, mark!));
  if (m.away) return { ...nothing, note: 'He is not near this hole, so nothing was measured.' };
  const notes: string[] = [];
  if (gps.state === 'rough') notes.push(`GPS is weak: every distance could be off by ${gps.yards} yards.`);
  if (!m.green) notes.push('The green is not on the map for this hole.');
  if (m.green?.onGreen) notes.push('He is on the green.');
  if (m.green && mark && !info?.green)
    notes.push('The center is a spot he marked himself while standing on the green. The front and back are not known.');
  const approaching = !!m.green && !m.green.onGreen;
  if (flag && approaching) notes.push('The flag spot was placed by eye, so the real flag may be a few yards away.');
  const middle = mapped ? greenMiddle(info, mark) : mark;
  const tilt = approaching && middle && getTilt(courseId, hole);
  if (tilt) notes.push('The green slope is an estimate of the overall tilt, not how a putt breaks.');
  if (info?.fromPhoto) notes.push('This hole was placed by hand on an aerial photo, so its distances can be a few yards off.');
  if (info?.unchecked) notes.push('He has not yet checked that this hole was placed correctly, so it could be the wrong tee or green.');
  notes.push(mapped ? 'Only hazards drawn on the map are listed. There may be others.' : 'This hole has no map, so its hazards are not known.');
  return {
    frontYards: m.green?.front ?? null,
    centerYards: m.green?.center ?? null,
    backYards: m.green?.back ?? null,
    ...(flag && approaching && { flagSpotYards: Math.round(distanceYards(position, flag)) }),
    ...(tilt && { greenSlope: describeTilt(tilt, facingGreen(position, middle!, info?.line ?? null)) }),
    hazards: m.hazards.map((h) => ({ name: hazardName(h), reachYards: h.reach, clearYards: h.carry })),
    note: notes.join(' '),
  };
}
