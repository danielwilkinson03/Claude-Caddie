import type { GpsState } from '../gps/gps';
import type { Round } from '../types';

/** Measured distances from where the golfer stands, or why there are none. */
export async function distancesFromHere(_round: Round, _hole: number, _gps: GpsState): Promise<unknown> {
  return null;
}
