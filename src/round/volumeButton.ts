import { Capacitor } from '@capacitor/core';
import { useEffect, useRef } from 'react';
import { PRESSED, RoundScreenPhone } from './screenOn';

/** Calls back on a quick press of either volume button, which then leaves the volume alone. Only while `on`. */
export function useVolumeButton(on: boolean, onPress: () => void) {
  const latest = useRef(onPress);
  latest.current = onPress;
  useEffect(() => {
    if (!on) return;
    const press = () => {
      document.dispatchEvent(new Event(PRESSED));
      latest.current();
    };
    if (Capacitor.isNativePlatform()) {
      const listening = RoundScreenPhone.addListener('volume', press);
      return () => void listening.then((l) => l.remove()).catch(() => undefined);
    }
    // For trying it in a browser, on a keyboard with volume keys.
    const key = (e: KeyboardEvent) => /^AudioVolume(Up|Down)$/.test(e.key) && !e.repeat && press();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [on]);
}
