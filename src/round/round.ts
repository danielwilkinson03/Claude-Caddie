import { distanceYards, progress, projectionAt } from '../course/geo';
import { isAccurate } from '../gps/gps';
import type { CourseSummary, Debrief, FirstPutt, GpsFix, HoleScore, LatLon, Round, Shot } from '../types';

/** Pure changes to a round. Each returns a new round, which the caller saves. */

export function newRound(id: string, course: CourseSummary, now: number, mapped = true): Round {
  if (!course.holes.length) throw new Error('A round needs at least one hole.');
  return {
    id,
    courseId: mapped ? course.id : null,
    courseName: course.name,
    startedAt: now,
    finishedAt: null,
    holes: course.holes.map((h) => ({ ...h })),
    currentHole: course.holes[0]!.number,
    scores: {},
    shots: [],
  };
}

const EMPTY: HoleScore = { strokes: null, putts: null, penalties: 0 };

export const scoreOf = (round: Round, hole: number): HoleScore => round.scores[hole] ?? EMPTY;

export function setScore(round: Round, hole: number, change: Partial<HoleScore>): Round {
  const next = { ...scoreOf(round, hole), ...change };
  // Putts are part of the strokes, so they can never be more than them.
  if (next.strokes !== null && next.putts !== null && next.putts > next.strokes) next.putts = next.strokes;
  if (!next.putts) delete next.firstPutt;
  return { ...round, scores: { ...round.scores, [hole]: next } };
}

export function setPar(round: Round, hole: number, par: number): Round {
  return { ...round, holes: round.holes.map((h) => (h.number === hole ? { ...h, par } : h)) };
}

/** The hole `step` places along in playing order, or null past either end. */
export function neighbour(round: Round, step: number): number | null {
  const index = round.holes.findIndex((h) => h.number === round.currentHole);
  return round.holes[index + step]?.number ?? null;
}

export interface Totals {
  strokes: number;
  toPar: number;
  putts: number;
  /** Scored holes where putts were entered, so a partial total is never passed off as complete. */
  puttHoles: number;
  holesScored: number;
}

/** Counts only holes with a score, so an unfinished round is compared with the par of what was played. */
export function totals(round: Round): Totals {
  const sum: Totals = { strokes: 0, toPar: 0, putts: 0, puttHoles: 0, holesScored: 0 };
  for (const hole of round.holes) {
    const { strokes, putts } = scoreOf(round, hole.number);
    if (strokes === null) continue;
    sum.strokes += strokes;
    sum.toPar += strokes - hole.par;
    if (putts !== null) {
      sum.putts += putts;
      sum.puttHoles++;
    }
    sum.holesScored++;
  }
  return sum;
}

export const toPar = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `−${-n}`);

export const shotsOn = (round: Round, hole: number) => round.shots.filter((s) => s.hole === hole);

/** The ball has come to rest where the golfer now stands, which also ends the shot before. */
export function addShot(round: Round, id: string, hole: number, start: GpsFix | null, now: number): Round {
  const last = shotsOn(round, hole).at(-1);
  const shots = round.shots.map((s) => (s === last && !s.end ? { ...s, end: start } : s));
  return { ...round, shots: [...shots, { id, hole, club: null, start, end: null, at: now }] };
}

/** Fills in a position that arrived just after the shot was marked. */
export function placeShot(round: Round, id: string, start: GpsFix): Round {
  const shot = round.shots.find((s) => s.id === id);
  if (!shot || shot.start) return round;
  const onHole = shotsOn(round, shot.hole);
  const before = onHole[onHole.indexOf(shot) - 1];
  return {
    ...round,
    shots: round.shots.map((s) => (s === shot ? { ...s, start } : s === before && !s.end ? { ...s, end: start } : s)),
  };
}

export function changeShot(round: Round, id: string, change: Partial<Pick<Shot, 'club' | 'end' | 'endMarked' | 'mishit'>>): Round {
  return { ...round, shots: round.shots.map((s) => (s.id === id ? { ...s, ...change } : s)) };
}

/**
 * Adds a shot he forgot to mark, before shot `beforeId`, or last on the hole when that is null. Nobody knows where it
 * was hit from, so it gets no start, and the shot before no longer claims to have reached the next one.
 */
export function insertShot(round: Round, id: string, hole: number, beforeId: string | null, now: number): Round {
  const onHole = shotsOn(round, hole);
  const at = beforeId === null ? onHole.length : onHole.findIndex((s) => s.id === beforeId);
  const next = onHole[at];
  const before = onHole[at - 1];
  if (at < 0) return round;
  const joined = next && before && !before.endMarked && before.end?.at === next.start?.at;
  // Shots are put in time order when they are listed for Claude.
  const time = next ? (before ? (before.at + next.at) / 2 : next.at - 1) : Math.max(now, (before?.at ?? 0) + 1);
  const added: Shot = { id, hole, club: null, start: null, end: next?.start ?? null, at: time };
  const shots = round.shots.flatMap((s) =>
    s === next ? [added, s] : s === before && joined ? [{ ...s, end: null }] : [s],
  );
  return { ...round, shots: next ? shots : [...shots, added] };
}

/** What the score would be if every shot was marked: shots, putts and penalties. Null when it can't be worked out. */
export function countedScore(round: Round, hole: number): number | null {
  const { putts, penalties } = scoreOf(round, hole);
  const marked = shotsOn(round, hole).length;
  return marked && putts !== null ? marked + putts + penalties : null;
}

/**
 * How many shots he took but didn't mark on a hole: the score, less putts, penalties and marked shots. Below zero when
 * more were marked than the score allows. Null when the score or putts are missing, because then nobody can tell.
 */
export function missingShots(round: Round, hole: number): number | null {
  const { strokes, putts, penalties } = scoreOf(round, hole);
  return strokes === null || putts === null ? null : strokes - putts - penalties - shotsOn(round, hole).length;
}

/** The holes with shots he didn't mark, in the order he played them. */
export const holesMissingShots = (round: Round) =>
  round.holes
    .map((h) => ({ hole: h.number, missing: missingShots(round, h.number) ?? 0 }))
    .filter((h) => h.missing > 0);

/**
 * Puts a shot where he says he hit it from, which is also where the shot before finished. It never counts as measured.
 * The shot moves to the place in the order that fits the hole's `line`.
 */
export function showShot(round: Round, id: string, spot: LatLon, line: LatLon[], now: number): Round {
  const shot = round.shots.find((s) => s.id === id);
  // A position from GPS is better than one from memory.
  if (!shot || (shot.start && !shot.start.tapped)) return round;
  const flat = projectionAt(line[0]!);
  const xy = line.map(flat.toXY);
  const along = (p: LatLon) => progress(flat.toXY(p), xy);
  const without = removeShot(round, id);
  const next = shotsOn(without, shot.hole).find((s) => s.start && along(s.start) > along(spot));
  const inPlace = insertShot(without, id, shot.hole, next?.id ?? null, now);

  const start: GpsFix = { lat: spot.lat, lon: spot.lon, accuracyM: 0, at: now, tapped: true };
  const onHole = shotsOn(inPlace, shot.hole);
  const index = onHole.findIndex((s) => s.id === id);
  const before = onHole[index - 1];
  const follows = before && !before.endMarked && (!before.end || before.end.tapped);
  const { end, at } = onHole[index]!;
  return {
    ...inPlace,
    shots: inPlace.shots.map((s) =>
      s.id === id ? { ...shot, start, end: shot.endMarked ? shot.end : end, at } : follows && s === before ? { ...s, end: start } : s,
    ),
  };
}

/** Adds a forgotten shot where he tapped. */
export const insertShotAt = (round: Round, id: string, hole: number, spot: LatLon, line: LatLon[], now: number) =>
  showShot(insertShot(round, id, hole, null, now), id, spot, line, now);

export const FIRST_PUTTS: Record<FirstPutt, string> = {
  under5: 'under 5 feet',
  '5to10': '5 to 10 feet',
  '10to20': '10 to 20 feet',
  '20to40': '20 to 40 feet',
  over40: 'over 40 feet',
};

export const DEBRIEF: { key: keyof Debrief; question: string }[] = [
  { key: 'feltGood', question: 'What felt good?' },
  { key: 'costMe', question: 'What cost you strokes?' },
  { key: 'howIWas', question: 'How were you playing? Tired, sore, relaxed?' },
];

/** The questions he answered, leaving out any he skipped. */
export const answersOf = (round: Round) =>
  DEBRIEF.map(({ key, question }) => ({ question, answer: round.debrief?.[key].trim() ?? '' })).filter((a) => a.answer);

/** The round in progress: the newest unfinished one. */
export const activeRound = (rounds: Round[]) =>
  rounds.filter((r) => r.finishedAt === null).sort((a, b) => b.startedAt - a.startedAt)[0];

/** Removes a shot. If the shot before ended where this one began, it now runs to where this one ended. */
export function removeShot(round: Round, id: string): Round {
  const shot = round.shots.find((s) => s.id === id);
  if (!shot) return round;
  const onHole = shotsOn(round, shot.hole);
  const before = onHole[onHole.indexOf(shot) - 1];
  const joined = before && !before.endMarked && before.end?.at === shot.start?.at;
  return {
    ...round,
    shots: round.shots.filter((s) => s !== shot).map((s) => (joined && s === before ? { ...s, end: shot.end } : s)),
  };
}

/**
 * Shots he marked on a hole from a time on, by the GPS clock, which can differ from the phone's. One he added later as
 * forgotten has no measured start, and its time says nothing about when he hit it.
 */
export const markedSince = (round: Round, hole: number, since: number) =>
  shotsOn(round, hole).filter((s) => s.start && !s.start.tapped && s.start.at >= since);

/**
 * Makes `to` the current hole, taking along the shots marked on `from` since a time, because they were hit from the next
 * tee. A shot that seemed to end where the first of them began no longer does.
 */
export function moveOn(round: Round, from: number, to: number, since: number): Round {
  const taken = markedSince(round, from, since);
  const first = taken[0];
  if (!first) return { ...round, currentHole: to };
  const onHole = shotsOn(round, from);
  const before = onHole[onHole.indexOf(first) - 1];
  // Going back joins them up again, as if they had been marked there.
  const last = shotsOn(round, to).at(-1);
  const shots = round.shots
    .filter((s) => !taken.includes(s))
    .map((s) => {
      if (s === before && !s.endMarked && s.end?.at === first.start!.at) return { ...s, end: null };
      return s === last && !s.end ? { ...s, end: first.start } : s;
    });
  return { ...round, currentHole: to, shots: [...shots, ...taken.map((s) => ({ ...s, hole: to }))] };
}

export type Measured = { yards: number } | { yards: null; why: 'open' | 'no-gps' | 'weak-gps' | 'tapped' };

/** A length only when both ends were accurate. Otherwise the reason there isn't one. */
export function measure(start: GpsFix | null, end: GpsFix | null): Measured {
  if (!start || !end) return { yards: null, why: 'no-gps' };
  if (start.tapped || end.tapped) return { yards: null, why: 'tapped' };
  if (!isAccurate(start) || !isAccurate(end)) return { yards: null, why: 'weak-gps' };
  return { yards: Math.round(distanceYards(start, end)) };
}

export function shotLength(shot: Shot): Measured {
  if (shot.start && !shot.end) return { yards: null, why: 'open' };
  return measure(shot.start, shot.end);
}
