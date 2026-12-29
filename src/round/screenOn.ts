import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { useEffect } from 'react';

interface RoundScreenPlugin {
  /** Shows the app over the lock screen, and holds off the phone's screen timeout. */
  set(options: { overLock: boolean; stayOn: boolean }): Promise<void>;
  /** Quick presses of a volume button. While anything is listening, the buttons don't change the volume. */
  addListener(event: 'volume', onPress: () => void): Promise<PluginListenerHandle>;
}

export const RoundScreenPhone = registerPlugin<RoundScreenPlugin>('RoundScreen');

/** Sent to the page when a button on the phone is used, which counts as touching the screen. */
export const PRESSED = 'phone-button';

/** Long enough to walk up, look and choose a club. Always on would drain the battery before the 18th. */
export const STAY_ON_MS = 2 * 60_000;

/** Past this he has probably finished or stopped, so the phone's own lock takes over again. */
export const OVER_LOCK_MS = 25 * 60_000;

type SetScreen = (overLock: boolean, stayOn: boolean) => void;

const setPhone: SetScreen = (overLock, stayOn) => {
  if (Capacitor.isNativePlatform()) void RoundScreenPhone.set({ overLock, stayOn }).catch(() => undefined);
};

/** Runs until the returned function is called. `page` is the document, or a stand-in when testing. */
export function holdScreen(page: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>, set: SetScreen): () => void {
  let touched = Date.now();
  let dim: ReturnType<typeof setTimeout> | undefined;
  let lock: ReturnType<typeof setTimeout> | undefined;
  const apply = () => {
    clearTimeout(dim);
    clearTimeout(lock);
    const idle = Date.now() - touched;
    if (idle >= OVER_LOCK_MS) return set(false, false);
    set(true, true);
    dim = setTimeout(() => set(true, false), STAY_ON_MS);
    lock = setTimeout(() => {
      clearTimeout(dim);
      set(false, false);
    }, OVER_LOCK_MS - idle);
  };
  const touch = () => {
    touched = Date.now();
    apply();
  };
  // Android pauses timers while the screen is off, so check the clock again when it comes back on.
  const seen = () => page.visibilityState === 'visible' && apply();
  apply();
  page.addEventListener('pointerdown', touch);
  page.addEventListener(PRESSED, touch);
  page.addEventListener('visibilitychange', seen);
  return () => {
    clearTimeout(dim);
    clearTimeout(lock);
    page.removeEventListener('pointerdown', touch);
    page.removeEventListener(PRESSED, touch);
    page.removeEventListener('visibilitychange', seen);
    set(false, false);
  };
}

/** While a hole is showing: the screen stays on for two minutes after a touch, and for 25 it needs no unlocking. */
export function useScreenOn() {
  useEffect(() => holdScreen(document, setPhone), []);
}
