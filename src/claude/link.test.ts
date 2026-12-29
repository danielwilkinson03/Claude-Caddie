import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Club, Round } from '../types';
import * as vault from './keyVault';
import { buildDocs, cleanAddress, connect, disconnect, forgetService, sendChanges } from './link';

vi.mock('./keyVault', { spy: true });

// Made-up golfer, course and numbers.
const clubs: Club[] = [{ id: 'c7', name: '7 iron', carryYards: 145, order: 0 }];
const here = { lat: 30.123, lon: -40.456, accuracyM: 4, at: 1 };
const round = (id: string, finishedAt: number | null): Round => ({
  id,
  courseId: 'way/1',
  courseName: 'Test Links',
  startedAt: 1,
  finishedAt,
  holes: [{ number: 1, par: 4 }],
  currentHole: 1,
  scores: { 1: { strokes: 4, putts: 2, penalties: 0 } },
  shots: [{ id: 's', hole: 1, club: 'c7', start: here, end: { ...here, lat: 30.1242 }, at: 1 }],
});

describe('cleanAddress', () => {
  it.each([
    ['https://claude-caddie.example.workers.dev/', 'https://claude-caddie.example.workers.dev'],
    [' claude-caddie.example.workers.dev/mcp ', 'https://claude-caddie.example.workers.dev'],
    ['http://claude-caddie.example.workers.dev', null],
    ['hello', null],
    ['', null],
  ])('reads "%s"', (typed, expected) => expect(cleanAddress(typed)).toBe(expected));
});

describe('buildDocs', () => {
  it('describes the current hole only while a round is being played', () => {
    const measured = { roundId: 'a', hole: 1, at: Date.now(), distances: { centerYards: 150 } };
    expect(Object.keys(buildDocs([round('a', 2)], clubs)).sort()).toEqual(['clubs', 'round:a', 'stats']);
    expect(JSON.parse(buildDocs([round('a', null)], clubs, { measured }).now!)).toMatchObject({
      hole: 1,
      distancesFromHere: { centerYards: 150 },
    });
  });
  it('drops distances measured on another hole or a while ago', () => {
    const now = (change: object) => {
      const measured = { roundId: 'a', hole: 1, at: Date.now(), distances: { centerYards: 150 }, ...change };
      return JSON.parse(buildDocs([round('a', null)], clubs, { measured }).now!) as { distancesFromHere: unknown };
    };
    for (const change of [{ hole: 2 }, { roundId: 'b' }, { at: Date.now() - 6 * 60_000 }])
      expect(now(change).distancesFromHere).toBeNull();
  });
  it('drops distances once another shot is marked', () => {
    const at = Date.now();
    const measured = { roundId: 'a', hole: 1, at, distances: { centerYards: 150 } };
    const hit = round('a', null);
    hit.shots = [{ id: 'new', hole: 1, club: null, start: null, end: null, at: at + 1 }];
    expect(JSON.parse(buildDocs([hit], clubs, { measured }).now!).distancesFromHere).toBeNull();
  });
  it('includes the course he picked and the advice he kept', () => {
    const kept = { id: 'k', kind: 'hole' as const, text: 'Aim left.', courseId: 'way/1', hole: 1, savedAt: 1 };
    const focus = { ...kept, id: 'f', kind: 'focus' as const, text: 'Tee shots', courseId: null, hole: null };
    const docs = buildDocs([round('a', null)], clubs, { course: { courseId: 'way/1' }, advice: [kept, focus] });
    expect(JSON.parse(docs.course!)).toEqual({ courseId: 'way/1' });
    expect(JSON.parse(docs.now!)).toMatchObject({ courseId: 'way/1', planHeKept: 'Aim left.' });
    expect(JSON.parse(docs.stats!).adviceHeKept).toEqual([{ kind: 'focus', text: 'Tee shots' }]);
    expect(buildDocs([round('a', null)], clubs)).not.toHaveProperty('course');
  });
  it("never contains his friends' names or scores", () => {
    const group = { players: [{ id: 'p', name: 'Made-up Friend', strokesGiven: 3 }], scores: { p: { 1: 6 } }, myStrokesGiven: 0, games: ['skins' as const] };
    const sent = JSON.stringify(buildDocs([{ ...round('a', null), group }, { ...round('b', 2), group }], clubs));
    expect(sent).not.toMatch(/Made-up Friend|strokesGiven|skins|group/i);
  });
  it('never contains a GPS position', () => {
    const sent = JSON.stringify(buildDocs([round('a', null), round('b', 2)], clubs));
    expect(sent).not.toMatch(/30\.12|40\.45|"lat|"lon|accuracyM/);
  });
});

describe('sendChanges', () => {
  const link = { url: 'https://service.example', secret: 'x', claimed: true };
  let sent: { changed: Record<string, string>; names: string[] }[];
  let status: number;
  beforeEach(() => {
    sent = [];
    status = 200;
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => saved.get(k) ?? null,
      setItem: (k: string, v: string) => void saved.set(k, v),
    });
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      if (status === 0) throw new TypeError('Failed to fetch');
      if (status === 200) sent.push(JSON.parse(String(init.body)));
      return Response.json({}, { status });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends only what changed, and says when something is gone', async () => {
    await sendChanges(link, { stats: '1', 'round:a': '1' });
    await sendChanges(link, { stats: '1', 'round:a': '1' });
    await sendChanges(link, { stats: '2', 'round:a': '1' });
    await sendChanges(link, { stats: '2' });
    expect(sent).toEqual([
      { changed: { stats: '1', 'round:a': '1' }, names: ['stats', 'round:a'] },
      { changed: { stats: '2' }, names: ['stats', 'round:a'] },
      { changed: {}, names: ['stats'] },
    ]);
  });
  it('sends again after losing signal', async () => {
    status = 0;
    await expect(sendChanges(link, { stats: '1' })).rejects.toThrow('signal');
    status = 200;
    await sendChanges(link, { stats: '1' });
    expect(sent).toHaveLength(1);
  });
});

describe('disconnect', () => {
  const secrets = new Map<string, string>();
  let status = 200;
  beforeEach(async () => {
    status = 200;
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    vi.stubGlobal('fetch', async () => Response.json({}, { status }));
    vi.spyOn(vault, 'readSecret').mockImplementation(async (name) => secrets.get(name) ?? null);
    vi.spyOn(vault, 'saveSecret').mockImplementation(async (name, value) => void secrets.set(name, value));
    vi.spyOn(vault, 'forgetSecret').mockImplementation(async (name) => void secrets.delete(name));
    await connect('https://service.example');
    expect(secrets.size).toBe(1);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('works when the service was made again and no longer knows this phone', async () => {
    status = 401;
    await disconnect();
    expect(secrets.size).toBe(0);
  });
  it('keeps the link if the copy may still be there, unless told to forget it', async () => {
    status = 404;
    await expect(disconnect()).rejects.toThrow();
    expect(secrets.size).toBe(1);
    await forgetService();
    expect(secrets.size).toBe(0);
  });
});
