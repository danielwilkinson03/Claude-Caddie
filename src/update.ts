import { App as Phone } from '@capacitor/app';
import { useEffect, useSyncExternalStore } from 'react';

// Tells whoever has the app when a new official version is out. Android installs it over the old one and keeps what is
// saved. Official versions are releases tagged like v1.0.70, where the last number is the build. Everyday builds have
// other tags, so they are never offered.
const REPO = 'danielwilkinson03/Claude-Caddie';
const API = `https://api.github.com/repos/${REPO}`;
const FILE = 'claude-caddie.apk';
export const INSTALL_GUIDE = `https://github.com/${REPO}#install-it`;
const CHECK_AGAIN_MS = 60 * 60_000;
const TIMEOUT_MS = 10_000;

export interface Version {
  name: string;
  build: number;
}

const readVersion = (text: string): Version | null => {
  const build = /^\d+\.\d+\.(\d+)$/.exec(text)?.[1];
  return build === undefined ? null : { name: text, build: Number(build) };
};

/** The official versions in GitHub's list of tags, newest first. */
export function officialIn(tags: unknown): Version[] {
  if (!Array.isArray(tags)) return [];
  return tags
    .map((tag: { ref?: unknown } | null) => readVersion(String(tag?.ref).replace(/^refs\/tags\/v/, '')))
    .filter((v) => v !== null)
    .sort((a, b) => b.build - a.build);
}

/** Asks GitHub for the newest official version. Null when there is none. Throws when GitHub can't be reached. */
export async function findNewest(installed: Version, get: (path: string) => Promise<Response> = ask): Promise<Version | null> {
  const reply = await get('/git/matching-refs/tags/v?per_page=100');
  if (!reply.ok) throw new Error('GitHub refused');
  for (const version of officialIn(await reply.json())) {
    if (version.build <= installed.build) return installed;
    // A withdrawn version leaves its tag behind, so make sure there is still something to download.
    const release = await get(`/releases/tags/v${version.name}`);
    if (release.status === 404) continue;
    if (!release.ok) throw new Error('GitHub refused');
    const { assets } = (await release.json()) as { assets?: { name?: string }[] };
    if (assets?.some((a) => a.name === FILE)) return version;
  }
  return null;
}
const ask = (path: string) => fetch(API + path, { signal: AbortSignal.timeout(TIMEOUT_MS) });

export const downloadOf = (version: Version) => `https://github.com/${REPO}/releases/download/v${version.name}/${FILE}`;

interface Known {
  /** The version on this phone. Null in a browser and in the test app, which official versions can't update. */
  installed: Version | null;
  /** The newer version, if there is one. */
  update: Version | null;
  state: 'checking' | 'checked' | 'failed';
}
let known: Known = { installed: null, update: null, state: 'checking' };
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
    const installed = info && !info.id?.endsWith('.test') ? readVersion(info.version) : null;
    if (!installed) return;
    learn({ installed });
  }
  if (Date.now() - lastCheck < CHECK_AGAIN_MS) return;
  if (!navigator.onLine) return learn({ state: 'failed' });
  lastCheck = Date.now();
  try {
    const newest = await findNewest(known.installed!);
    learn({ update: newest && newest.build > known.installed!.build ? newest : null, state: 'checked' });
  } catch {
    lastCheck = 0; // Asked again the next time a menu page opens.
    learn({ state: 'failed' });
  }
}

export function useUpdate(): Known {
  useEffect(() => {
    // Also when he comes back to an app that was left open.
    const look = () => void (document.hidden || check());
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  return useSyncExternalStore(subscribe, () => known);
}
