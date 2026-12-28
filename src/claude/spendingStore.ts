import { useSyncExternalStore } from 'react';
import { spendingNow, type Spending } from './spending';

// Kept outside the app's saved data, because that goes into backups and restoring an old backup would undo this
// month's total and the limit.
const KEY = 'claude-spending';
const listeners = new Set<() => void>();
/** Used when the phone refuses to save, so the limit still works until the app closes. */
let unsaved: string | null = null;

function saved(): string | null {
  return unsaved ?? localStorage.getItem(KEY);
}

export function readSpending(): Spending {
  try {
    return spendingNow(JSON.parse(saved() ?? 'null') as Partial<Spending> | null, Date.now());
  } catch {
    return spendingNow(null, Date.now());
  }
}

export function updateSpending(change: (now: Spending) => Spending): void {
  const text = JSON.stringify(change(readSpending()));
  try {
    localStorage.setItem(KEY, text);
    unsaved = null;
  } catch {
    unsaved = text;
  }
  listeners.forEach((l) => l());
}

export function useSpending(): Spending {
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, saved);
  return readSpending();
}
