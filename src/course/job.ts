import { useSyncExternalStore } from 'react';
import type { FoundCourse } from './download';

/** The search or download under way. Kept outside the screen, so opening another menu doesn't lose it or its result. */
interface State {
  work: { doing: string } | { failed: string } | null;
  found: FoundCourse[] | null;
}

let state: State = { work: null, found: null };
const listeners = new Set<() => void>();

export const getJob = () => state;

export function setJob(change: Partial<State>) {
  state = { ...state, ...change };
  for (const tell of listeners) tell();
}

export const useJob = () =>
  useSyncExternalStore((tell) => {
    listeners.add(tell);
    return () => listeners.delete(tell);
  }, getJob);

/** True while a search or download is running, so that a second one can't start. */
export const isBusy = () => !!state.work && 'doing' in state.work;
