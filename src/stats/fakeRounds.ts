import type { Fairway, HoleInfo, Round, TeeRating } from '../types';

// Made-up rounds for tests.

export const DAY = 24 * 60 * 60 * 1000;
const PARS = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4];
const INDEXES = [7, 3, 15, 11, 1, 9, 17, 13, 5, 8, 4, 16, 12, 2, 10, 18, 14, 6];

export const holesOf = (count: number): HoleInfo[] =>
  PARS.slice(0, count).map((par, i) => ({ number: i + 1, par, strokeIndex: INDEXES[i] }));

/** Slope 113 and rating 72 make a differential equal the score minus 72. */
export const EVEN_TEE: TeeRating = { rating: 72, slope: 113 };

interface Options {
  day?: number;
  count?: number;
  tee?: TeeRating | null;
  putts?: number | null;
  penalties?: number;
  fairway?: Fairway;
}

/** A round that many over par, spread one stroke at a time from the first hole. */
export function fakeRound(over: number, options: Options = {}): Round {
  const { day = 0, count = 18, tee = EVEN_TEE, putts = 2, penalties = 0, fairway } = options;
  const holes = holesOf(count);
  const each = Math.floor(over / count);
  const extra = over - each * count;
  return {
    id: `r${day}`,
    courseId: null,
    courseName: 'Example Links',
    startedAt: 1_700_000_000_000 + day * DAY,
    finishedAt: 1_700_000_000_000 + day * DAY + 1,
    holes,
    currentHole: 1,
    scores: Object.fromEntries(
      holes.map((h, i) => [h.number, { strokes: h.par + each + (i < extra ? 1 : 0), putts, penalties, fairway }]),
    ),
    shots: [],
    tee,
  };
}
