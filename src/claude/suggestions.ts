import { useSyncExternalStore } from 'react';
import { store } from '../storage/store';
import { checkDistances, readSuggestions, saveAdvice, type Suggestion } from './advice';
import { askService, startSending } from './link';

/**
 * Suggestions from Claude that wait for Daniel's answer. They are held in memory only: nothing Claude sends is saved
 * until he keeps it, and the service still has the rest.
 */

/** Ids he has answered that the service hasn't been told about yet, so that they never come back. */
const ANSWERED = 'claude-answered';

/** Ids he kept that aren't on the phone's disk yet. The service holds the only other copy until they are. */
const saving = new Set<string>();

let waiting: Suggestion[] = [];
const listeners = new Set<() => void>();
const show = (next: Suggestion[]) => {
  waiting = next;
  listeners.forEach((l) => l());
};
export const useSuggestions = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => waiting,
  );

function readAnswered(): string[] {
  try {
    return JSON.parse(localStorage.getItem(ANSWERED) ?? '[]') as string[];
  } catch {
    return [];
  }
}
const setAnswered = (ids: string[]) => localStorage.setItem(ANSWERED, JSON.stringify(ids));
const addAnswered = (ids: string[]) => setAnswered([...new Set([...readAnswered(), ...ids])]);

async function check(): Promise<boolean> {
  try {
    const told = readAnswered();
    if (told.length) {
      if (!(await askService('POST', '/phone/suggestions/answered', { ids: told }))) return false;
      setAnswered(readAnswered().filter((id) => !told.includes(id)));
    }
    const reply = await askService('GET', '/phone/suggestions');
    if (!reply) return false;
    // He may have answered some while the reply was on its way.
    const done = new Set([...told, ...readAnswered()]);
    const kept = (id: string) => store.get('advice', id) !== undefined;
    const sent = readSuggestions(reply.suggestions).filter((s) => !done.has(s.id));
    const fresh = sent.filter((s) => !saving.has(s.id) && !kept(s.id));
    // Saved, but the app closed before noting it. The service hears about it on the next check.
    addAnswered(sent.filter((s) => !saving.has(s.id) && kept(s.id)).map((s) => s.id));
    show(checkDistances(fresh, store.list('rounds'), store.list('clubs')));
    return true;
  } catch {
    // No signal, most likely. What is already showing stays, and the next check catches up.
    return false;
  }
}

let last: Promise<unknown> = Promise.resolve();
/** Looks for new suggestions. Returns false when the service couldn't be reached. One at a time, so an old reply can't undo a new one. */
export function checkSuggestions(): Promise<boolean> {
  const run = last.then(check);
  last = run;
  return run;
}

/** Keeps or refuses suggestions. Works without signal. */
export function answer(suggestions: Suggestion[], keep: boolean): void {
  const ids = suggestions.map((s) => s.id);
  const tell = () => {
    ids.forEach((id) => saving.delete(id));
    addAnswered(ids);
    void checkSuggestions();
  };
  if (keep) {
    ids.forEach((id) => saving.add(id));
    // If the save fails, the app says so and the service keeps its copy.
    saveAdvice(suggestions).then(tell, () => undefined);
  } else tell();
  show(waiting.filter((s) => !ids.includes(s.id)));
}

/** Starts sending golf data to the service and looking for Claude's suggestions. Call once, after the store is open. */
export async function startSync(): Promise<void> {
  await startSending();
  window.addEventListener('online', () => void checkSuggestions());
  // He comes back here from the Claude app, which is when something new is most likely.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkSuggestions();
  });
  void checkSuggestions();
}
