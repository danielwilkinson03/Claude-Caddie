import { useEffect, useState } from 'react';

const kept = new Map<string, unknown>();

/** Like useState, but still there when he comes back to the screen. Forgotten when the app closes. */
export function useRemembered<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => (kept.has(key) ? (kept.get(key) as T) : initial));
  useEffect(() => {
    kept.set(key, value);
  }, [key, value]);
  return [value, setValue] as const;
}

export const recall = (key: string) => kept.get(key);
export const remember = (key: string, value: unknown) => void kept.set(key, value);
