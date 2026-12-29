import { registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { useEffect, useState } from 'react';
import type { LatLon } from '../types';

export interface Heading {
  /** Where the phone points, in degrees clockwise from true north. */
  deg: number;
  /** The phone says its compass needs moving about before it can be trusted. */
  unsure: boolean;
}

interface CompassPlugin {
  /** The place is needed because a compass points to magnetic north, which is up to 20 degrees off in parts of the US. */
  start(place: LatLon): Promise<void>;
  stop(): Promise<void>;
  addListener(event: 'heading', listener: (heading: Heading) => void): Promise<PluginListenerHandle>;
}

/** For trying the screen in a browser. It has no magnetic correction, so only the phone's own version is used for real. */
class BrowserCompass implements CompassPlugin {
  private listener: ((heading: Heading) => void) | null = null;
  private turned = (e: Event) => {
    const { alpha } = e as DeviceOrientationEvent;
    if (alpha !== null) this.listener?.({ deg: (360 - alpha) % 360, unsure: false });
  };
  async start() {
    window.addEventListener('deviceorientationabsolute', this.turned);
  }
  async stop() {
    window.removeEventListener('deviceorientationabsolute', this.turned);
  }
  async addListener(_event: 'heading', listener: (heading: Heading) => void) {
    this.listener = listener;
    return { remove: async () => void (this.listener = null) };
  }
}

const Compass = registerPlugin<CompassPlugin>('Compass', { web: () => new BrowserCompass() });

/** No reading for this long after opening means the phone has no working compass. */
const GIVE_UP_MS = 4000;

/** The compass, running only while the calling panel is open. Null until the first reading, and 'none' without a compass. */
export function useHeading(place: LatLon): Heading | 'none' | null {
  const [heading, setHeading] = useState<Heading | 'none' | null>(null);
  // Magnetic north doesn't change over a golf course, so the place it started from will do.
  const [from] = useState(place);
  useEffect(() => {
    let open = true;
    const give = (h: Heading | 'none') => open && setHeading(h);
    const listening = Compass.addListener('heading', give);
    void listening.then(() => (open ? Compass.start({ lat: from.lat, lon: from.lon }) : undefined)).catch(() => give('none'));
    const timer = setTimeout(() => open && setHeading((h) => h ?? 'none'), GIVE_UP_MS);
    return () => {
      open = false;
      clearTimeout(timer);
      void Compass.stop().catch(() => undefined);
      void listening.then((l) => l.remove()).catch(() => undefined);
    };
  }, [from]);
  return heading;
}
