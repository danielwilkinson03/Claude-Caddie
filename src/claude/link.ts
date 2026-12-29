import { useSyncExternalStore } from 'react';
import { activeRound } from '../round/round';
import { insightsForClaude } from '../stats/insights';
import { store } from '../storage/store';
import type { Advice, Club, Round } from '../types';
import { adviceFor, ideasFrom } from './advice';
import { chosenCourse, courseForClaude } from './coursePlan';
import { clubStats, currentHole, gameStats, roundDetail } from './gameData';
import { forgetSecret, readSecret, saveSecret } from './keyVault';

/**
 * Keeps the private service (server/) that the Claude app reads from up to date. Only finished summaries are sent,
 * never GPS positions. Nothing on the course waits for this: without signal it simply catches up later.
 */

interface Link {
  url: string;
  secret: string;
  /** False when the service's reply was lost, so it may or may not know this phone yet. */
  claimed: boolean;
}

export class LinkProblem extends Error {
  constructor(
    message: string,
    /** The service answered that it doesn't know this phone. */
    readonly unknownPhone = false,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 15_000;
const SENT = 'claude-link-sent';

/** Turns whatever was pasted into the service's https address, or null. */
export function cleanAddress(typed: string): string | null {
  const text = typed.trim();
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    return (url.protocol === 'https:' && url.hostname.includes('.')) || local ? url.origin : null;
  } catch {
    return null;
  }
}

async function call(link: Link, method: string, path: string, body?: object): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(link.url + path, {
      method,
      headers: { Authorization: `Bearer ${link.secret}`, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new LinkProblem("Couldn't reach your Claude service. Check your signal and try again.");
  }
  if (response.ok) {
    try {
      return (await response.json()) as Record<string, unknown>;
    } catch {
      throw new LinkProblem("That address isn't a Claude Caddie service. Check it and try again.");
    }
  }
  if (response.status === 409)
    throw new LinkProblem(
      'That service is already connected to another copy of the app. See "Starting over" in the setup guide.',
    );
  if (response.status === 401)
    throw new LinkProblem('Your Claude service no longer knows this phone. Disconnect, then connect again.', true);
  if (response.status === 404)
    throw new LinkProblem("That address isn't a Claude Caddie service. Check it and try again.");
  throw new LinkProblem('Your Claude service had a problem. Try again in a few minutes.');
}

/** Distances from where the golfer stood when he asked. They hold for that hole only, and not for long. */
export interface Measured {
  roundId: string;
  hole: number;
  at: number;
  distances: unknown;
}
const DISTANCES_LAST_MS = 5 * 60_000;

/** What Claude is told besides rounds and clubs. */
export interface Extras {
  measured?: Measured | null;
  /** The course he wants a game plan for. */
  course?: object | null;
  /** What he has kept from Claude. */
  advice?: Advice[];
}

/** Every summary Claude can read, by name. The names are part of the service's interface (server/src/phone.ts). */
export function buildDocs(rounds: Round[], clubs: Club[], { measured = null, course = null, advice = [] }: Extras = {}): Record<string, string> {
  const docs: Record<string, unknown> = {
    stats: { ...gameStats(rounds), ...insightsForClaude(rounds), adviceHeKept: ideasFrom(advice).map(({ kind, text }) => ({ kind, text })) },
    clubs: clubStats(clubs, rounds),
  };
  if (course) docs.course = course;
  for (const round of rounds) docs[`round:${round.id}`] = roundDetail(round, clubs);
  const playing = activeRound(rounds);
  if (playing) {
    const current =
      measured?.roundId === playing.id &&
      measured.hole === playing.currentHole &&
      // He marks a shot and walks off, so the distance no longer describes where he is.
      !playing.shots.some((s) => s.at > measured.at) &&
      Date.now() - measured.at < DISTANCES_LAST_MS;
    docs.now = {
      ...currentHole(playing, playing.currentHole, clubs, rounds),
      planHeKept: adviceFor(advice, playing.courseId, playing.currentHole)?.text ?? null,
      distancesFromHere: current ? measured.distances : null,
    };
  }
  return Object.fromEntries(Object.entries(docs).map(([name, value]) => [name, JSON.stringify(value)]));
}

async function fingerprint(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

/** What the service already has. Only saves data use, so losing it just means sending everything again. */
function readSent(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(SENT) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export async function sendChanges(link: Link, docs: Record<string, string>): Promise<void> {
  const sent = readSent();
  const now: Record<string, string> = {};
  const changed: Record<string, string> = {};
  for (const [name, json] of Object.entries(docs)) {
    now[name] = await fingerprint(json);
    if (now[name] !== sent[name]) changed[name] = json;
  }
  const removed = Object.keys(sent).some((name) => !(name in docs));
  if (!removed && !Object.keys(changed).length) return;
  await call(link, 'PUT', '/phone/data', { changed, names: Object.keys(docs) });
  localStorage.setItem(SENT, JSON.stringify(now));
}

export interface LinkState {
  /** Null until the phone has been checked. */
  connected: boolean | null;
  address: string | null;
  sending: boolean;
  problem: string | null;
}

let link: Link | null = null;
let state: LinkState = { connected: null, address: null, sending: false, problem: null };
const listeners = new Set<() => void>();
const set = (change: Partial<LinkState>) => {
  state = { ...state, ...change };
  listeners.forEach((l) => l());
};
export const useLink = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );

async function readLink(): Promise<Link | null> {
  const saved = await readSecret('claude-link');
  return saved ? (JSON.parse(saved) as Link) : null;
}

export async function openLink(): Promise<void> {
  const saved = await readLink().catch(() => null);
  link = saved?.claimed ? saved : null;
  set({ connected: link !== null, address: link?.url ?? null });
}

const newSecret = () =>
  [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function connect(address: string): Promise<void> {
  const url = cleanAddress(address);
  if (!url) throw new LinkProblem('Paste the whole address, ending in "workers.dev".');
  // Trying again reuses the secret, in case the service accepted it but the reply was lost.
  const earlier = await readLink().catch(() => null);
  const next: Link = { url, secret: earlier?.url === url ? earlier.secret : newSecret(), claimed: false };
  await saveSecret('claude-link', JSON.stringify(next));
  await call(next, 'POST', '/phone/claim');
  link = { ...next, claimed: true };
  await saveSecret('claude-link', JSON.stringify(link));
  localStorage.removeItem(SENT);
  set({ connected: true, address: url, problem: null });
  void syncNow();
}

/** Deletes everything from the service and signs Claude out of it. The golf data on the phone is untouched. */
export async function disconnect(): Promise<void> {
  try {
    if (link) await call(link, 'DELETE', '/phone');
  } catch (error) {
    // It was already erased or made again, so there is nothing left to delete.
    if (!(error instanceof LinkProblem && error.unknownPhone)) throw error;
  }
  await forgetService();
}

/** Forgets the service without telling it, for when it was deleted or can't be reached. */
export async function forgetService(): Promise<void> {
  await forgetSecret('claude-link');
  localStorage.removeItem(SENT);
  link = null;
  set({ connected: false, address: null, problem: null });
}

/** Asks the connected service for something. Null when no service is connected. */
export async function askService(method: string, path: string, body?: object): Promise<Record<string, unknown> | null> {
  return link && call(link, method, path, body);
}

export async function getCode(): Promise<string> {
  if (!link) throw new LinkProblem('Connect this phone first.');
  const { code } = await call(link, 'POST', '/phone/code');
  return String(code);
}

let measured: Measured | null = null;
let last: Promise<unknown> = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | undefined;
/** Kept apart from `timer`, so that it never delays sending a new shot. */
let expiry: ReturnType<typeof setTimeout> | undefined;

function syncSoon(ms: number) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), ms);
}

/** Sends whatever changed. Returns false, and tries again later, if it couldn't. */
export function syncNow(fromHere: Measured | null = measured): Promise<boolean> {
  measured = fromHere;
  clearTimeout(timer);
  const run = last.then(async () => {
    if (!link) return false;
    set({ sending: true });
    try {
      const [rounds, clubs, chosen] = [store.list('rounds'), store.list('clubs'), chosenCourse()];
      const course = chosen && courseForClaude(chosen, rounds, clubs);
      await sendChanges(link, buildDocs(rounds, clubs, { measured, course: course || null, advice: store.list('advice') }));
      set({ sending: false, problem: null });
      // Takes the distances back once they are too old, instead of leaving them with Claude.
      const left = measured && measured.at + DISTANCES_LAST_MS - Date.now();
      clearTimeout(expiry);
      if (left !== null && left > 0) expiry = setTimeout(() => void syncNow(), left + 1000);
      return true;
    } catch (error) {
      set({ sending: false, problem: error instanceof Error ? error.message : String(error) });
      syncSoon(60_000);
      return false;
    }
  });
  last = run;
  return run;
}

/** Starts keeping the service up to date. */
export async function startSending(): Promise<void> {
  await openLink();
  store.subscribe(() => {
    if (link) syncSoon(3000);
  });
  window.addEventListener('online', () => void syncNow());
  document.addEventListener('visibilitychange', () => void syncNow());
  void syncNow();
}
