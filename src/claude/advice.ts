import { sameHole } from '../course/saved';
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

/** What a club leaves is worked out from its usual distance, so it must never read like a measurement. */
function sayAbout(text: string, estimates: Set<number>): string {
  return text.replace(/(?<!\b(?:about|around|roughly|nearly|almost)[\s*_]+)(?<![\d.,])\d+(?![\d%]|[.,]\d)/gi, (n) =>
    estimates.has(Number(n)) ? `about ${n}` : n,
  );
}

/**
 * Takes out every distance that the app didn't work out for that hole or for his clubs, and says "about" with the ones
 * that are estimates.
 */
export function checkDistances(suggestions: Suggestion[], rounds: Round[], clubs: Club[], describe = courseForClaude): Suggestion[] {
  const courses = new Map<string, ReturnType<typeof courseForClaude>>();
  const clubYards = new Set<number>();
  collectYards(clubStats(clubs, rounds), clubYards);
  return suggestions.map((s) => {
    const yards = new Set(clubYards);
    const estimates = new Set<number>();
    if (s.courseId !== null) {
      if (!courses.has(s.courseId)) courses.set(s.courseId, describe(s.courseId, rounds, clubs));
      const hole = courses.get(s.courseId)?.holes.find((h) => h.hole === s.hole);
      collectYards(hole, yards);
      const { teeShots: shots = [], ...rest } = hole ?? {};
      const measured = new Set(clubYards);
      collectYards(rest, measured);
      for (const { leavesAboutYards } of shots) if (!measured.has(leavesAboutYards)) estimates.add(leavesAboutYards);
    }
    return { ...s, text: sayAbout(removeUnknownDistances(s.text, { yards, typed: new Set() }), estimates) };
  });
}

export const lostDistance = (text: string) => text.includes(LEFT_OUT);

const newestFirst = (a: Advice, b: Advice) => b.savedAt - a.savedAt;

/** Whether advice is about a hole, including when its course is listed under another name. */
export const isAbout = (a: Suggestion, courseId: string | null, hole: number): boolean =>
  a.kind === 'hole' && courseId !== null && sameHole(courseId, '', hole).some((h) => h.id === a.courseId && h.hole === a.hole);

/** The plan he kept for a hole. The newest wins, in case the app closed before an older one was removed. */
export const adviceFor = (advice: Advice[], courseId: string | null, hole: number): Advice | null =>
  advice.filter((a) => isAbout(a, courseId, hole)).sort(newestFirst)[0] ?? null;

/** What he is working on: the focus first, then practice ideas, newest first. */
export function ideasFrom(advice: Advice[]): Advice[] {
  const newest = [...advice].sort(newestFirst);
  return [...newest.filter((a) => a.kind === 'focus').slice(0, 1), ...newest.filter((a) => a.kind === 'practice')];
}

/** Saved advice that this would take the place of. There is one plan for each hole, and one focus. */
export const replacedBy = (advice: Advice[], next: Suggestion): Advice[] =>
  advice.filter(
    (a) => a.id !== next.id && a.kind === next.kind && next.kind !== 'practice' && a.courseId === next.courseId && a.hole === next.hole,
  );

/** Resolves once the advice is on the phone's disk. */
export function saveAdvice(kept: Suggestion[]): Promise<void> {
  const replaced = kept.flatMap((s) => replacedBy(store.list('advice'), s));
  const savedAt = Date.now();
  const saved = store.putAll(kept.map((s) => ({ collection: 'advice', id: s.id, value: { ...s, savedAt } satisfies Advice })));
  for (const { id } of replaced) void store.delete('advice', id);
  return saved;
}

export const removeAdvice = (id: string) => void store.delete('advice', id);
