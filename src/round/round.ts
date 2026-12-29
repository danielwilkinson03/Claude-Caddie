import { distanceYards } from '../course/geo';
import { isAccurate } from '../gps/gps';
import type { CourseSummary, GpsFix, HoleScore, Round, Shot } from '../types';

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
 * Shots he marked on a hole from a time on. One he added later as forgotten has no measured start, and its time says
 * nothing about when he hit it.
 */
export const markedSince = (round: Round, hole: number, since: number) =>
  shotsOn(round, hole).filter((s) => s.at >= since && s.start && !s.start.tapped);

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
