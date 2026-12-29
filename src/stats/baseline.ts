/**
 * Published averages that strokes gained compares with. They are other golfers' results, never Daniel's.
 * - Strokes to finish by distance and lie: Broadie, "Assessing Golfer Performance on the PGA TOUR" (2012), Table B.1.
 * - Putts by distance: the same research, as quoted by The DIY Golfer, with 16 and 33 feet from the paper itself.
 * - What amateurs usually lose: Broadie, "Assessing Golfer Performance Using Golfmetrics" (2008), Table 4.
 */

export type Lie = 'tee' | 'fairway' | 'rough' | 'sand';

/** [x, y] pairs in rising x. */
type Line = readonly (readonly [number, number])[];

/** Reads between two points. Below the first it stays level, and past the last it carries on at the same slope. */
function read(line: Line, x: number): number {
  if (x <= line[0]![0]) return line[0]![1];
  const at = line.findIndex(([px]) => px >= x);
  const [x2, y2] = line.at(at)!;
  const [x1, y1] = line.at(at < 0 ? -2 : at - 1)!;
  return y1 + ((y2 - y1) * (x - x1)) / (x2 - x1);
}

const YARDS = [
  10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400, 420,
  440, 460, 480, 500, 520, 540, 560, 580, 600,
];
const STROKES = {
  fairway: [
    2.18, 2.4, 2.52, 2.6, 2.66, 2.7, 2.72, 2.75, 2.77, 2.8, 2.85, 2.91, 2.98, 3.08, 3.19, 3.32, 3.45, 3.58, 3.69, 3.78,
    3.84, 3.88, 3.95, 4.03, 4.11, 4.19, 4.27, 4.34, 4.42, 4.5, 4.58, 4.66, 4.74, 4.82, 4.89,
  ],
  rough: [
    2.34, 2.59, 2.7, 2.78, 2.87, 2.91, 2.93, 2.96, 2.99, 3.02, 3.08, 3.15, 3.23, 3.31, 3.42, 3.53, 3.64, 3.74, 3.83, 3.9,
    3.95, 4.02, 4.11, 4.21, 4.3, 4.4, 4.49, 4.58, 4.68, 4.77, 4.87, 4.96, 5.06, 5.15, 5.25,
  ],
  sand: [
    2.43, 2.53, 2.66, 2.82, 2.92, 3.15, 3.21, 3.24, 3.24, 3.23, 3.21, 3.22, 3.28, 3.4, 3.55, 3.7, 3.84, 3.93, 4, 4.04, 4.12,
    4.26, 4.41, 4.55, 4.69, 4.83, 4.97, 5.11, 5.25, 5.4, 5.54, 5.68, 5.82, 5.96, 6.1,
  ],
  /** From 100 yards. The table has no shorter tee shots. */
  tee: [
    2.92, 2.99, 2.97, 2.99, 3.05, 3.12, 3.17, 3.25, 3.45, 3.65, 3.71, 3.79, 3.86, 3.92, 3.96, 3.99, 4.02, 4.08, 4.17, 4.28,
    4.41, 4.54, 4.65, 4.74, 4.79, 4.82,
  ],
};
const lineOf = (strokes: number[]): Line => strokes.map((s, i) => [YARDS[YARDS.length - strokes.length + i]!, s]);
const LINES = {
  fairway: lineOf(STROKES.fairway),
  rough: lineOf(STROKES.rough),
  sand: lineOf(STROKES.sand),
  tee: lineOf(STROKES.tee),
};

/** Strokes a tour player averages to finish from here. A null lie is unknown, so it is taken as half fairway, half rough. */
export function strokesFrom(yards: number, lie: Lie | null): number {
  if (lie === null) return (strokesFrom(yards, 'fairway') + strokesFrom(yards, 'rough')) / 2;
  return read(LINES[lie === 'tee' && yards < 100 ? 'fairway' : lie], yards);
}

const PUTTS: Line = [
  [3, 1.04], [4, 1.13], [5, 1.23], [6, 1.34], [7, 1.42], [8, 1.5], [9, 1.56], [10, 1.61], [16, 1.8], [30, 1.98], [33, 2],
  [50, 2.14], [90, 2.4],
];
export const puttsFrom = (feet: number) => read(PUTTS, feet);

/**
 * What golfers usually lose to a tour average per 18 holes, for three groups scoring 70-83, 84-97 and 98-120.
 * The tour average is the middle of the paper's two tour groups. The short game includes sand.
 */
const USUAL = [
  { longGame: 0, shortGame: 0, putting: 0 },
  { longGame: 8.25, shortGame: 1.4, putting: 1.3 },
  { longGame: 15.35, shortGame: 4.4, putting: 2.8 },
  { longGame: 23.55, shortGame: 8.8, putting: 5.6 },
];
/** The paper doesn't split the long game. Arccos figures in Golf Monthly put it at 26 parts driving to 38 approach. */
const DRIVING_SHARE = 26 / (26 + 38);

/** How a golfer who loses this much in all usually loses it. */
export function usualSplit(totalLost: number) {
  const part = (key: keyof (typeof USUAL)[number]) =>
    read(USUAL.map((group) => [group.longGame + group.shortGame + group.putting, group[key]]), totalLost);
  const long = part('longGame');
  return {
    driving: long * DRIVING_SHARE,
    approach: long * (1 - DRIVING_SHARE),
    shortGame: part('shortGame'),
    putting: part('putting'),
  };
}
