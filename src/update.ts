import { App as Phone } from '@capacitor/app';
import { useEffect, useSyncExternalStore } from 'react';

// Tells whoever has the app when a new official version is out. Android installs it over the old one and keeps what is
// saved. Official versions are the repo's tags such as v1.0.70, where the last number is the build. Everyday builds have
// other tags, so they are never offered.
const REPO = 'danielwilkinson03/Claude-Caddie';
const TAGS = `https://api.github.com/repos/${REPO}/git/matching-refs/tags/v?per_page=100`;
export const INSTALL_GUIDE = `https://github.com/${REPO}#install-it`;
const CHECK_AGAIN_MS = 60 * 60_000;
const TIMEOUT_MS = 10_000;

export interface Version {
  name: string;
  build: number;
}

/** The newest official version in GitHub's answer. Null when there is none, or the answer makes no sense. */
export function newestOf(tags: unknown): Version | null {
  if (!Array.isArray(tags)) return null;
  const versions = tags.flatMap((tag: { ref?: unknown } | null) => {
    const [, name, build] = /^refs\/tags\/v(\d+\.\d+\.(\d+))$/.exec(String(tag?.ref)) ?? [];
    return name ? [{ name, build: Number(build) }] : [];
  });
  return versions.reduce<Version | null>((best, v) => (best && best.build >= v.build ? best : v), null);
}

export const downloadOf = (version: Version) => `https://github.com/${REPO}/releases/download/v${version.name}/claude-caddie.apk`;

interface Known {
  /** The version on this phone. Null in a browser. */
  installed: Version | null;
  /** The newest official version, or null until GitHub has answered. */
  newest: Version | null;
}
let known: Known = { installed: null, newest: null };
let lastCheck = 0;
const listeners = new Set<() => void>();
const learn = (more: Partial<Known>) => {
  known = { ...known, ...more };
  listeners.forEach((l) => l());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

async function check() {
  if (!known.installed) {
    const info = await Phone.getInfo().catch(() => null);
    if (!info) return;
    learn({ installed: { name: info.version, build: Number(info.build) } });
  }
  if (!navigator.onLine || Date.now() - lastCheck < CHECK_AGAIN_MS) return;
  lastCheck = Date.now();
  try {
    const reply = await fetch(TAGS, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!reply.ok) throw new Error();
    learn({ newest: newestOf(await reply.json()) });
  } catch {
    lastCheck = 0; // Asked again the next time a menu page opens.
  }
}

/** The version on this phone, the newest one, and `update` when the newest one isn't installed yet. */
export function useUpdate(): Known & { update: Version | null } {
  useEffect(() => void check(), []);
  const { installed, newest } = useSyncExternalStore(subscribe, () => known);
  return { installed, newest, update: installed && newest && newest.build > installed.build ? newest : null };
}
