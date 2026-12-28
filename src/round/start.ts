import { newId, store } from '../storage/store';
import type { CourseSummary, TeeRating } from '../types';
import { newRound } from './round';

/** Saves a new round and gives its id. `known` is false when the course has nothing to find it by next time. */
export function startRound(course: CourseSummary, tee: TeeRating | null, known = true): string {
  const round = { ...newRound(newId(), course, Date.now(), known), tee };
  void store.put('rounds', round.id, round);
  return round.id;
}
