import type { Round } from '../types';

/** An estimate, never a measured distance. Always show it labelled as "plays like". */
export interface PlaysLike {
  yards: number;
}

/** What `measuredYards` to the middle of the green plays like, or null when the conditions aren't known. */
export function usePlaysLike(_round: Round, _hole: number, _measuredYards: number | null): PlaysLike | null {
  return null;
}

/** One line under the map with the wind and the plays-like distance. Shows nothing when there is nothing to say. */
export function ConditionsLine(_props: { round: Round; hole: number; playsLike: PlaysLike | null }) {
  return null;
}
