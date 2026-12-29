import { store } from '../storage/store';
import type { Advice, Club, Round } from '../types';
import { courseForClaude } from './coursePlan';
import { collectYards, LEFT_OUT, removeUnknownDistances } from './distanceGuard';
import { clubStats } from './gameData';

// Advice from Claude: what a suggestion must look like, and what happens when Daniel keeps one.

/** Something Claude sent that he hasn't answered yet. It isn't saved. */
export type Suggestion = Omit<Advice, 'savedAt'>;

const KINDS: Advice['kind'][] = ['hole', 'focus', 'practice'];
const MOST_TEXT = 1000;

/** Reads what the service sent, leaving out anything that isn't a whole suggestion. */
export function readSuggestions(sent: unknown): Suggestion[] {
  if (!Array.isArray(sent)) return [];
  return sent.flatMap<Suggestion>((s: Partial<Suggestion> | null) => {
    const kind = KINDS.find((k) => k === s?.kind);
    if (!s || !kind || typeof s.id !== 'string' || typeof s.text !== 'string') return [];
    const text = s.text.trim();
    if (!text || text.length > MOST_TEXT) return [];
    if (kind !== 'hole') return [{ id: s.id, kind, text, courseId: null, hole: null }];
    if (typeof s.courseId !== 'string' || !Number.isInteger(s.hole)) return [];
    return [{ id: s.id, kind, text, courseId: s.courseId, hole: s.hole! }];
  });
}

/** Takes out every distance that the app didn't work out for that hole or for his clubs. */
export function checkDistances(suggestions: Suggestion[], rounds: Round[], clubs: Club[], describe = courseForClaude): Suggestion[] {
  const courses = new Map<string, ReturnType<typeof courseForClaude>>();
  const clubYards = new Set<number>();
  collectYards(clubStats(clubs, rounds), clubYards);
  return suggestions.map((s) => {
    const yards = new Set(clubYards);
    if (s.courseId !== null) {
      if (!courses.has(s.courseId)) courses.set(s.courseId, describe(s.courseId, rounds, clubs));
      collectYards(courses.get(s.courseId)?.holes.find((h) => h.hole === s.hole), yards);
    }
    return { ...s, text: removeUnknownDistances(s.text, { yards, typed: new Set() }) };
  });
}

export const lostDistance = (text: string) => text.includes(LEFT_OUT);

/** The plan he kept for a hole. */
export const adviceFor = (advice: Advice[], courseId: string | null, hole: number): Advice | null =>
  advice.find((a) => a.kind === 'hole' && courseId !== null && a.courseId === courseId && a.hole === hole) ?? null;

/** What he is working on: the focus first, then practice ideas, newest first. */
export const ideasFrom = (advice: Advice[]): Advice[] =>
  advice
    .filter((a) => a.kind !== 'hole')
    .sort((a, b) => Number(b.kind === 'focus') - Number(a.kind === 'focus') || b.savedAt - a.savedAt);

/** Saved advice that this would take the place of. There is one plan for each hole, and one focus. */
export const replacedBy = (advice: Advice[], next: Suggestion): Advice[] =>
  advice.filter(
    (a) => a.id !== next.id && a.kind === next.kind && next.kind !== 'practice' && a.courseId === next.courseId && a.hole === next.hole,
  );

export function saveAdvice(kept: Suggestion[]): void {
  const replaced = kept.flatMap((s) => replacedBy(store.list('advice'), s));
  const savedAt = Date.now();
  void store.putAll(kept.map((s) => ({ collection: 'advice', id: s.id, value: { ...s, savedAt } satisfies Advice })));
  for (const { id } of replaced) void store.delete('advice', id);
}

export const removeAdvice = (id: string) => void store.delete('advice', id);
