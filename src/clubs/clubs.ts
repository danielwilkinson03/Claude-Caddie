import { shotLength } from '../round/round';
import type { Club, Round } from '../types';

/** With fewer measured shots than this, one odd shot would swing the number too much. */
export const MIN_SHOTS = 5;

const STARTER_BAG = [
  'Driver', '3 Wood', '5 Wood', '4 Hybrid', '5 Iron', '6 Iron', '7 Iron',
  '8 Iron', '9 Iron', 'PW', 'GW', 'SW', 'LW', 'Putter',
];

export const starterBag = (id: () => string): Club[] =>
  STARTER_BAG.map((name, order) => ({ id: id(), name, carryYards: null, order }));

export const isPutter = (club: Club) => /putter/i.test(club.name);

export const bagOf = (clubs: Club[]) => clubs.filter((c) => !c.retired).sort((a, b) => a.order - b.order);

/** The bag with one club moved a place up (-1) or down (1), renumbered. Returns only the clubs that changed. */
export function moveClub(clubs: Club[], id: string, by: -1 | 1): Club[] {
  const bag = bagOf(clubs);
  const from = bag.findIndex((c) => c.id === id);
  const other = bag[from + by];
  if (from < 0 || !other) return [];
  const moved = [...bag];
  moved[from + by] = bag[from]!;
  moved[from] = other;
  return moved.map((c, order) => ({ ...c, order })).filter((c) => bag.find((b) => b.id === c.id)!.order !== c.order);
}

export interface ClubDistance {
  club: Club;
  yards: number;
  /** Measured shots behind the number, or null when it is the one Daniel typed in. */
  shots: number | null;
}

/** Every measured length for each club id. */
export function lengthsByClub(rounds: Round[]): Map<string, number[]> {
  const lengths = new Map<string, number[]>();
  for (const round of rounds)
    for (const shot of round.shots) {
      const { yards } = shotLength(shot);
      if (yards !== null && yards > 0 && shot.club && !shot.mishit) lengths.set(shot.club, [...(lengths.get(shot.club) ?? []), yards]);
    }
  return lengths;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

/** How far a club goes: the middle of his measured shots once there are enough, else what he entered, else unknown. */
export function clubDistance(club: Club, lengths: Map<string, number[]>): ClubDistance | null {
  const measured = lengths.get(club.id) ?? [];
  if (measured.length >= MIN_SHOTS) return { club, yards: median(measured), shots: measured.length };
  return club.carryYards === null ? null : { club, yards: club.carryYards, shots: null };
}

/** The club whose usual distance is nearest the target. Null when no club has a known distance. */
export function suggestClub(yards: number, clubs: Club[], lengths: Map<string, number[]>): ClubDistance | null {
  let best: ClubDistance | null = null;
  for (const club of bagOf(clubs)) {
    if (isPutter(club)) continue;
    const known = clubDistance(club, lengths);
    if (known && (!best || Math.abs(known.yards - yards) < Math.abs(best.yards - yards))) best = known;
  }
  return best;
}

/** The widest space between neighbouring clubs when they are lined up by distance. Needs three to mean anything. */
export function biggestGap(distances: ClubDistance[]): { longer: Club; shorter: Club; yards: number } | null {
  if (distances.length < 3) return null;
  const sorted = [...distances].sort((a, b) => b.yards - a.yards);
  const gaps = sorted.slice(1).map((d, i) => ({ longer: sorted[i]!.club, shorter: d.club, yards: sorted[i]!.yards - d.yards }));
  return gaps.reduce((a, b) => (b.yards > a.yards ? b : a));
}

export const describeSource = (d: ClubDistance) =>
  d.shots === null ? 'the distance you entered' : `middle of ${d.shots} tracked shots`;
