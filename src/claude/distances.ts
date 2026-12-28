import { holeDistances } from '../course/holeDistances';
import type { GpsState } from '../gps/gps';
import type { Round } from '../types';

/** Measured distances from where the golfer stands, or a plain reason why there are none. */
export async function distancesFromHere(round: Round, hole: number, gps: GpsState): Promise<unknown> {
  if (!gps.fix) return { none: 'The phone has no GPS position right now.' };
  if (!round.courseId) return { none: 'This course has no map in the app.' };
  const measured = await holeDistances(round.courseId, hole, gps.fix);
  if (!measured) return { none: 'The app has no map of this hole.' };
  return { measuredAt: new Date(gps.fix.at).toISOString(), ...measured };
}
