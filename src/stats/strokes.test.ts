import { describe, expect, it } from 'vitest';
import { FAKE_ID, fakeCourse, fakeSpot } from '../course/fakeCourse';
import { parseCourses } from '../course/osm';
import type { GpsFix, HoleScore, Round, Shot } from '../types';
import { puttsFrom, strokesFrom, usualSplit } from './baseline';
import { bigNumbers, causesOf } from './bigNumbers';
import { fakeRound } from './fakeRounds';
import { placeOn, spotsOn, type FindPlace } from './places';
import { playedHoles } from './stats';
import { splitHole, strokesGained } from './strokesGained';

// Hole 1 of the made-up course: 400 yards straight, fairway from 100 to 360, a bunker 20 yards short and right.
const course = parseCourses(FAKE_ID, 'Example Links', fakeCourse.elements)[0]!;
const onCourse: FindPlace = (_, hole) => placeOn(course, null, null, hole);
const at = (up: number, right = 0, change: Partial<GpsFix> = {}): GpsFix => ({ ...fakeSpot(up, right), accuracyM: 4, at: up, ...change });

type Start = GpsFix | null;
/** Every hole of the round is hole 1, so any number of the same hole can be played. */
function roundOf(starts: Start[], score: Partial<HoleScore>, count = 1, par = 4): Round {
  const holes = Array.from({ length: count }, (_, i) => ({ number: i + 1, par }));
  const shots: Shot[] = holes.flatMap((h) =>
    starts.map((start, i) => ({ id: `${h.number}-${i}`, hole: h.number, club: null, start, end: starts[i + 1] ?? null, at: i })),
  );
  const full: HoleScore = { strokes: starts.length + (score.putts ?? 0) + (score.penalties ?? 0), putts: null, penalties: 0, ...score };
  return { ...fakeRound(0), holes, shots, scores: Object.fromEntries(holes.map((h) => [h.number, full])) };
}
const firstHole: FindPlace = (round) => onCourse(round, 1);
const split = (round: Round) => splitHole(round, playedHoles(round)[0]!, firstHole);
const drive = at(0);
const fairway = at(240);
const bunker = at(380, 15);
const TWO_PUTTS = { putts: 2, firstPutt: '5to10' } as const;

describe('published averages', () => {
  it('reads the table, and between its rows', () => {
    expect(strokesFrom(400, 'tee')).toBe(3.99);
    expect(strokesFrom(600, 'tee')).toBe(4.82);
    expect(strokesFrom(100, 'tee')).toBe(2.92);
    expect(strokesFrom(160, 'fairway')).toBe(2.98);
    expect(strokesFrom(150, 'rough')).toBeCloseTo(3.19);
    expect(strokesFrom(20, 'sand')).toBe(2.53);
    expect(strokesFrom(3, 'fairway')).toBe(2.18);
    expect(strokesFrom(620, 'fairway')).toBeCloseTo(4.96);
    expect(strokesFrom(160, null)).toBeCloseTo((2.98 + 3.23) / 2);
    expect(puttsFrom(33)).toBe(2);
  });
  it('splits a total the way amateurs in the research did', () => {
    const middle = usualSplit(22.55);
    expect(middle.driving + middle.approach).toBeCloseTo(15.35);
    expect(middle.shortGame).toBeCloseTo(4.4);
    expect(middle.putting).toBeCloseTo(2.8);
    for (const total of [3, 11, 17, 30, 50]) {
      const s = usualSplit(total);
      expect(s.driving + s.approach + s.shortGame + s.putting).toBeCloseTo(total);
    }
    expect(usualSplit(-2)).toEqual({ driving: 0, approach: 0, shortGame: 0, putting: 0 });
  });
});

describe('where each shot was played from', () => {
  const lies = (round: Round) => {
    const spots = spotsOn(round, 1, firstHole(round, 1));
    return typeof spots === 'string' ? spots : spots.map((s) => s.lie);
  };
  it('reads the lie from the map', () => {
    expect(lies(roundOf([drive, fairway, at(200, 60), bunker, at(392)], { putts: 1 }))).toEqual(['tee', 'fairway', 'rough', 'sand', 'fairway']);
  });
  it("doesn't call it rough where this hole's fairway isn't drawn", () => {
    // Hole 3 has a line but no fairway, though hole 1 has one.
    const round = roundOf([at(0, 400), at(250, 440)], { putts: 1 });
    expect(spotsOn(round, 1, placeOn(course, fakeSpot(520, 380), null, 3))).toMatchObject([{ lie: 'tee' }, { lie: null }]);
  });
  it('believes what he recorded about the drive over the map', () => {
    expect(lies(roundOf([drive, at(240, 24)], { putts: 1, fairway: 'hit' }))).toEqual(['tee', 'fairway']);
    expect(lies(roundOf([drive, fairway], { putts: 1, fairway: 'left' }))).toEqual(['tee', 'rough']);
    expect(lies(roundOf([drive, at(230, -24)], { putts: 1, fairway: 'left' }))).toEqual(['tee', 'sand']);
  });
  it("says it doesn't know the lie without a map", () => {
    const round = roundOf([drive, fairway], { putts: 1 });
    expect(spotsOn(round, 1, placeOn(null, fakeSpot(400), null, 1))).toMatchObject([{ lie: 'tee' }, { lie: null }]);
  });
  it('measures to his flag when he placed one', () => {
    const round = roundOf([fairway], { putts: 1 });
    const [spot] = spotsOn(round, 1, placeOn(course, null, fakeSpot(410), 1)) as { yards: number }[];
    expect(spot!.yards).toBeCloseTo(170, 0);
  });
  it('follows a dogleg from the tee', () => {
    // Hole 3 bends, and only a green he marked himself says where it ends.
    const round = roundOf([at(0, 400)], { putts: 1 });
    const [spot] = spotsOn(round, 1, placeOn(course, fakeSpot(520, 380), null, 3)) as { yards: number }[];
    expect(spot!.yards).toBeGreaterThan(523);
  });
  it('needs a green, and a good position for every shot', () => {
    expect(spotsOn(roundOf([drive], { putts: 1 }), 1, null)).toBe('no-green');
    expect(lies(roundOf([drive, null], { putts: 1 }))).toBe('no-position');
    expect(lies(roundOf([drive, at(240, 0, { accuracyM: 40 })], { putts: 1 }))).toBe('no-position');
    expect(lies(roundOf([at(-5000), fairway], { putts: 1 }))).toBe('no-position');
  });
  it('uses a spot he tapped, but says so', () => {
    const tapped = at(240, 0, { tapped: true, accuracyM: 0 });
    expect(split(roundOf([drive, tapped, bunker], TWO_PUTTS))).toMatchObject({ tapped: true });
    expect(split(roundOf([drive, fairway, bunker], TWO_PUTTS))).toMatchObject({ tapped: false });
  });
});

describe('strokes lost on one hole', () => {
  it('splits the hole, and the parts add up to the whole', () => {
    const hole = split(roundOf([drive, fairway, bunker], TWO_PUTTS));
    if (typeof hole === 'string') throw new Error(hole);
    const { driving, approach, shortGame, putting } = hole.lost!;
    expect(driving).toBeCloseTo(1 + 2.98 - 3.99, 2);
    expect(approach).toBeCloseTo(1 + 2.595 - 2.98, 2);
    expect(shortGame).toBeCloseTo(1 + 1.46 - 2.595, 2);
    expect(putting).toBeCloseTo(2 - 1.46, 2);
    expect(driving + approach + shortGame + putting).toBeCloseTo(5 - 3.99, 2);
  });
  it('keeps penalties apart', () => {
    const hole = split(roundOf([drive, drive, fairway], { ...TWO_PUTTS, penalties: 1 }));
    if (typeof hole === 'string') throw new Error(hole);
    expect(hole.penalties).toBe(1);
    // Out of bounds: the drive that went nowhere lost exactly itself, and the second one counts as a drive too.
    expect(hole.lost!.driving).toBeCloseTo(1 - 0.01, 2);
    expect(Object.values(hole.lost!).reduce((a, b) => a + b)).toBeCloseTo(6 - 1 - 3.99, 2);
  });
  it("without the first putt's length, knows only the drive and the rest", () => {
    expect(split(roundOf([drive, fairway, bunker], { putts: 2 }))).toMatchObject({
      lost: null, driving: expect.closeTo(-0.01, 2), rest: expect.closeTo(1.02, 2),
    });
    expect(split(roundOf([drive], { putts: 2 }))).toBe('no-first-putt');
  });
  it('counts a chip-in without needing a putt', () => {
    expect(split(roundOf([drive, fairway, bunker], { putts: 0 }))).toMatchObject({ lost: { putting: 0, shortGame: expect.closeTo(1 - 2.595, 2) } });
  });
  it('calls the tee shot on a par 3 an approach', () => {
    expect(split(roundOf([at(240)], TWO_PUTTS, 1, 3))).toMatchObject({ driving: 0, lost: { driving: 0, approach: expect.any(Number) } });
  });
  it('leaves a hole out when anything is missing', () => {
    expect(split(roundOf([drive, fairway], { putts: 2, strokes: 5 }))).toBe('shots-missing');
    expect(split(roundOf([], { putts: 2, strokes: 5 }))).toBe('shots-missing');
    expect(split(roundOf([drive, fairway], { putts: null, strokes: 5 }))).toBe('no-putts');
  });
});

describe('strokes lost per 18 holes', () => {
  const good = (count: number, change: Partial<HoleScore> = {}) => roundOf([drive, fairway, bunker], { ...TWO_PUTTS, ...change }, count);
  it('says nothing before 18 holes', () => {
    expect(strokesGained([good(17)], firstHole)).toMatchObject({ holesPlayed: 17, holesCounted: 17, parts: null, simple: null, standsOut: null });
    expect(strokesGained([], firstHole)).toMatchObject({ holesPlayed: 0, parts: null });
  });
  it('gives every part from 18, and what stands out', () => {
    const s = strokesGained([good(18)], firstHole);
    expect(s.parts!.map((p) => [p.part, p.lost])).toEqual([
      ['driving', expect.closeTo(-0.2, 0)], ['approach', expect.closeTo(11, 0)], ['shortGame', expect.closeTo(-2.4, 0)], ['putting', expect.closeTo(9.7, 0)],
    ]);
    expect(s.biggest).toBe('approach');
    // Approach shots cost everyone a lot, but this much putting is unusual.
    expect(s.standsOut).toBe('putting');
  });
  it('splits off only the drive until enough first putts are recorded', () => {
    const s = strokesGained([good(17), good(3, { firstPutt: null })], firstHole);
    expect(s).toMatchObject({ parts: null, holesCounted: 20, holesWithEverything: 17, holesMissingFirstPutt: 3, biggest: null });
    expect(s.simple!.driving + s.simple!.afterTheDrive).toBeCloseTo(18 * 1.01, 0);
  });
  it('counts why holes were left out', () => {
    expect(strokesGained([good(18), good(2, { strokes: 9 }), good(1, { putts: null, strokes: 5 })], firstHole)).toMatchObject({
      holesPlayed: 21, holesCounted: 18, notCounted: { 'shots-missing': 2, 'no-putts': 1 },
    });
  });
});

describe('big numbers', () => {
  const causes = (round: Round) => causesOf(round, playedHoles(round)[0]!, firstHole);
  it('uses penalties and putts from the scorecard alone', () => {
    expect(causes(roundOf([], { strokes: 7, putts: 3, penalties: 1 }))).toEqual(['penalty', 'threePutt']);
    expect(causes(roundOf([], { strokes: 6, putts: 2 }))).toEqual([]);
    expect(causes(roundOf([], { strokes: 6 }))).toEqual([]);
  });
  it('tells apart trouble near the green from trouble getting there', () => {
    expect(causes(roundOf([drive, fairway, at(370), bunker], { putts: 2 }))).toEqual(['aroundGreen']);
    expect(causes(roundOf([drive, at(100), fairway, bunker], { putts: 2 }))).toEqual(['gettingThere']);
  });
  it('blames only the penalty for a drive played again', () => {
    expect(causes(roundOf([drive, drive, fairway], { putts: 2, penalties: 1 }))).toEqual(['penalty']);
  });
  it('always finds a cause for a double once every shot is known', () => {
    const starts = [drive, at(100), fairway, at(300), at(370), bunker];
    for (let shots = 1; shots <= 6; shots++)
      for (let far = 0; far <= Math.min(shots, 4); far++)
        for (let putts = 0; putts <= 3; putts++) {
          const played = [...starts.slice(0, far), ...starts.slice(4), ...starts.slice(4), ...starts.slice(4)].slice(0, shots);
          if (shots + putts >= 6) expect(causes(roundOf(played, { putts }))).not.toEqual([]);
        }
  });
  it('names the usual cause once there are enough, and counts the rest as not recorded', () => {
    const rounds = [
      roundOf([], { strokes: 7, putts: 3 }, 5), roundOf([], { strokes: 7, putts: 2, penalties: 1 }, 1), roundOf([], { strokes: 6, putts: 2 }, 3),
      roundOf([], { strokes: 4, putts: 2 }, 9),
    ];
    expect(bigNumbers(rounds, firstHole)).toMatchObject({ holesPlayed: 18, count: 9, per18Holes: 9, usual: 'threePutt', notEnoughRecorded: 3 });
    // With as many unexplained as the lead, they could all have another cause.
    expect(bigNumbers([...rounds, roundOf([], { strokes: 6, putts: 2 }, 1)], firstHole).usual).toBeNull();
    expect(bigNumbers(rounds.slice(1), firstHole).usual).toBeNull();
    expect(bigNumbers([], firstHole)).toMatchObject({ count: 0, per18Holes: null, usual: null });
  });
});
