import { Capacitor, registerPlugin } from '@capacitor/core';
import { useEffect } from 'react';

interface RoundScreenPlugin {
  /** Shows the app over the lock screen, and holds off the phone's screen timeout. */
  set(options: { overLock: boolean; stayOn: boolean }): Promise<void>;
}

const RoundScreenPhone = registerPlugin<RoundScreenPlugin>('RoundScreen');

/** Long enough to walk up, look and choose a club. Always on would drain the battery before the 18th. */
export const STAY_ON_MS = 2 * 60_000;

const set = (overLock: boolean, stayOn: boolean) => {
  if (Capacitor.isNativePlatform()) void RoundScreenPhone.set({ overLock, stayOn }).catch(() => undefined);
};

/** While a hole is showing: the screen stays on for two minutes after a touch, and needs no unlocking. */
export function useScreenOn() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const awake = () => {
      set(true, true);
      clearTimeout(timer);
      timer = setTimeout(() => set(true, false), STAY_ON_MS);
    };
    const seen = () => document.visibilityState === 'visible' && awake();
    awake();
    document.addEventListener('pointerdown', awake);
    document.addEventListener('visibilitychange', seen);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerdown', awake);
      document.removeEventListener('visibilitychange', seen);
      set(false, false);
    };
  }, []);
}
