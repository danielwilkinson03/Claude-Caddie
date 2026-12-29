// How he has done on one hole every time he played it, whichever way round the course listed it.

import { greenInRegulation, playedHoles } from '../stats/stats';
import type { PlayedHole } from '../stats/stats';
import type { Round } from '../types';
import type { Course } from './osm';
import { getCourse } from './saved';

/** Something has to happen this often, and more than once, to be called usual. */
const USUAL_SHARE = 0.4;
/** Fewer times round than this say nothing about what usually happens. */
export const MIN_PLAYS = 3;

/** Every finished time round this hole, newest first. */
export function holeHistory(courseId: string | null, hole: number, rounds: Round[], course: (id: string) => Course | null = getCourse): PlayedHole[] {
  if (!courseId) return [];
  const wayIds = new Map<string, Map<number, number | null>>();
  /** The map's own id for the hole, which two courses sharing a nine both use. */
  const wayId = (id: string, number: number) => {
    let known = wayIds.get(id);
    if (!known) wayIds.set(id, (known = new Map(course(id)?.holes.map((h) => [h.number, h.wayId]))));
    return known.get(number) ?? null;
  };
  const here = wayId(courseId, hole);
  return rounds
    .filter((r) => r.finishedAt !== null && r.courseId !== null)
    .sort((a, b) => b.startedAt - a.startedAt)
    .flatMap((r) =>
      playedHoles(r).filter((h) => (here === null ? r.courseId === courseId && h.number === hole : wayId(r.courseId!, h.number) === here)),
    );
}

/** Average strokes. Only call it with at least one hole. */
export const averageOf = (played: PlayedHole[]) => played.reduce((sum, h) => sum + h.strokes, 0) / played.length;

export interface Often {
  what: string;
  times: number;
  /** Times it was recorded either way. */
  of: number;
}

/** What tends to go wrong here, most often first. Things he didn't record are left out, not counted as fine. */
export function usualTrouble(played: PlayedHole[]): Often[] {
  const often = (what: string, test: (h: PlayedHole) => boolean | null): Often => {
    const known = played.map(test).filter((v) => v !== null);
    return { what, times: known.filter(Boolean).length, of: known.length };
  };
  const drive = (side: 'left' | 'right') => (h: PlayedHole) => (h.par < 4 || !h.score.fairway ? null : h.score.fairway === side);
  return [
    often('Penalty strokes', (h) => h.score.penalties > 0),
    often('Drive went left', drive('left')),
    often('Drive went right', drive('right')),
    often('Three putts or more', (h) => (h.score.putts === null ? null : h.score.putts >= 3)),
  ]
    .filter((o) => o.of >= MIN_PLAYS && o.times >= 2 && o.times / o.of >= USUAL_SHARE)
    .sort((a, b) => b.times / b.of - a.times / a.of);
}

export function greensHit(played: PlayedHole[]): { hit: number; of: number } {
  const known = played.map(greenInRegulation).filter((v) => v !== null);
  return { hit: known.filter(Boolean).length, of: known.length };
}

/** What Claude is told about his record on a hole. Null when he hasn't finished a round there. */
export function historyForClaude(played: PlayedHole[]) {
  if (!played.length) return null;
  return {
    timesPlayed: played.length,
    averageStrokes: Math.round(averageOf(played) * 10) / 10,
    bestStrokes: Math.min(...played.map((h) => h.strokes)),
    usualTrouble: usualTrouble(played).map((o) => `${o.what}: ${o.times} of ${o.of} times`),
    ...(played.length < MIN_PLAYS && { note: 'Too few times round to show a pattern.' }),
  };
}
