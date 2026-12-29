import { conditionsForClaude } from '../conditions';
import { holeDistances } from '../course/holeDistances';
import { currentGps, waitForFix } from '../gps/gps';
import type { GpsFix, Round } from '../types';

/** Measured distances, wind and hills from where the golfer stands, or a plain reason why there are no distances. */
export async function distancesFromHere(round: Round, hole: number, fix: GpsFix | null): Promise<unknown> {
  const measured = round.courseId && fix ? await holeDistances(round.courseId, hole, fix, Date.now(), round.flags?.[hole] ?? null) : null;
  const conditions = conditionsForClaude(round, hole, fix, measured?.centerYards ?? null);
  const known = conditions && { conditions };
  if (!round.courseId) return { none: 'This course has no map in the app.', ...known };
  if (!fix) return { none: 'The phone has no GPS position right now.', ...known };
  if (!measured) return { none: 'The app has no map of this hole.', ...known };
  return { measuredAt: new Date(fix.at).toISOString(), ...measured, ...known };
}

/** GPS restarts when the screen changes, so this gives it a few seconds. The calling screen must be using `useGps()`. */
export async function measureFromHere(round: Round, hole: number): Promise<unknown> {
  const useful = round.courseId !== null && currentGps().status !== 'denied';
  return distancesFromHere(round, hole, useful ? await waitForFix() : null);
}
