import { holeDistances } from '../course/holeDistances';
import { currentGps, waitForFix } from '../gps/gps';
import type { GpsFix, Round } from '../types';

/** Measured distances from where the golfer stands, or a plain reason why there are none. */
export async function distancesFromHere(round: Round, hole: number, fix: GpsFix | null): Promise<unknown> {
  if (!fix) return { none: 'The phone has no GPS position right now.' };
  if (!round.courseId) return { none: 'This course has no map in the app.' };
  const measured = await holeDistances(round.courseId, hole, fix);
  if (!measured) return { none: 'The app has no map of this hole.' };
  return { measuredAt: new Date(fix.at).toISOString(), ...measured };
}

/** GPS restarts when the screen changes, so this gives it a few seconds. The calling screen must be using `useGps()`. */
export async function measureFromHere(round: Round, hole: number): Promise<unknown> {
  const useful = round.courseId !== null && currentGps().status !== 'denied';
  return distancesFromHere(round, hole, useful ? await waitForFix(6_000) : null);
}
