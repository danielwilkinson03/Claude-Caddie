import { countedScore } from '../round/round';
import type { Round } from '../types';
import { spotsOn, type FindPlace } from './places';
import { playedHoles, type PlayedHole } from './stats';

/** What went wrong on every double bogey or worse. */

export const CAUSES = {
  penalty: 'Penalty strokes',
  threePutt: 'Three putts or more',
  aroundGreen: 'Extra shots near the green',
  gettingThere: 'Extra shots getting to the green',
} as const;
export type Cause = keyof typeof CAUSES;

const NEAR_GREEN_YARDS = 50;
/** Fewer explained holes than this don't make a habit. */
export const BIG_NUMBERS_NEEDED = 5;

/** A hole can have several causes. With none, there wasn't enough recorded to tell. */
export function causesOf(round: Round, hole: PlayedHole, findPlace: FindPlace): Cause[] {
  const { putts, penalties } = hole.score;
  const causes: Cause[] = [];
  if (penalties > 0) causes.push('penalty');
  if (putts !== null && putts >= 3) causes.push('threePutt');
  const spots =
    countedScore(round, hole.number) === hole.strokes ? spotsOn(round, hole.number, findPlace(round, hole.number)) : [];
  if (typeof spots !== 'string') {
    const near = spots.filter((s) => s.yards <= NEAR_GREEN_YARDS).length;
    if (near >= 2) causes.push('aroundGreen');
    // A tee shot played again is the penalty's doing. Par allows two putts, so any other shot past par - 2 is an extra.
    const replayed = Math.max(0, spots.filter((s) => s.lie === 'tee').length - 1);
    if (spots.length - near - replayed > hole.par - 2) causes.push('gettingThere');
  }
  return causes;
}

export interface BigNumbers {
  holesPlayed: number;
  /** Holes at double bogey or worse. */
  count: number;
  per18Holes: number | null;
  /** Holes with each cause, most common first. */
  causes: { cause: Cause; holes: number }[];
  notEnoughRecorded: number;
  /** The one clear leader. Holes nobody can explain could belong to any other cause, so they count against it. */
  usual: Cause | null;
}

export function bigNumbers(rounds: Round[], findPlace: FindPlace): BigNumbers {
  const holes = rounds.flatMap((round) => playedHoles(round).map((hole) => ({ round, hole })));
  const found = holes
    .filter(({ hole }) => hole.strokes >= hole.par + 2)
    .map(({ round, hole }) => causesOf(round, hole, findPlace));
  const explained = found.filter((c) => c.length > 0).length;
  const causes = (Object.keys(CAUSES) as Cause[])
    .map((cause) => ({ cause, holes: found.filter((c) => c.includes(cause)).length }))
    .sort((a, b) => b.holes - a.holes);
  const clear = explained >= BIG_NUMBERS_NEEDED && causes[0]!.holes > causes[1]!.holes + found.length - explained;
  return {
    holesPlayed: holes.length,
    count: found.length,
    per18Holes: holes.length ? Math.round((found.length / holes.length) * 180) / 10 : null,
    causes,
    notEnoughRecorded: found.length - explained,
    usual: clear ? causes[0]!.cause : null,
  };
}
