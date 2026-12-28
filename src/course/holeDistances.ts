import type { GpsFix } from '../types';
import { judgeGps, measureHole } from './distances';
import type { Hazard } from './distances';
import { getCourse } from './saved';

export interface HoleDistancesForClaude {
  frontYards: number | null;
  centerYards: number | null;
  backYards: number | null;
  hazards: { name: string; reachYards: number; clearYards: number | null }[];
  /** Why something is missing or uncertain, in plain English. */
  note: string | null;
}

export function hazardName(h: Hazard): string {
  const what = h.kind === 'water' ? 'Water' : h.count > 1 ? `${h.count} bunkers` : 'Bunker';
  return `${what} ${h.side}`;
}

/** Measured distances for Claude to use in its answers. Null when the course or hole isn't on the phone. */
export async function holeDistances(
  courseId: string,
  hole: number,
  position: GpsFix,
  now = Date.now(),
): Promise<HoleDistancesForClaude | null> {
  const course = getCourse(courseId);
  const info = course?.holes.find((h) => h.number === hole);
  if (!course || !info?.line) return null;
  const nothing = { frontYards: null, centerYards: null, backYards: null, hazards: [] };
  const gps = judgeGps(position, now);
  if (gps.state !== 'good' && gps.state !== 'rough')
    return { ...nothing, note: 'GPS is not good enough to measure from right now.' };
  const m = measureHole(position, course, info);
  if (m.away) return { ...nothing, note: 'He is not near this hole, so nothing was measured.' };
  const notes: string[] = [];
  if (gps.state === 'rough') notes.push(`GPS is weak: every distance could be off by ${gps.yards} yards.`);
  if (!m.green) notes.push('The green is not on the map for this hole.');
  if (m.green?.onGreen) notes.push('He is on the green.');
  notes.push('Only hazards drawn on the map are listed. There may be others.');
  return {
    frontYards: m.green?.front ?? null,
    centerYards: m.green?.center ?? null,
    backYards: m.green?.back ?? null,
    hazards: m.hazards.map((h) => ({ name: hazardName(h), reachYards: h.reach, clearYards: h.carry })),
    note: notes.join(' '),
  };
}
