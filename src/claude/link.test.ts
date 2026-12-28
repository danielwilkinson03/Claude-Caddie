import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Club, Round } from '../types';
import { buildDocs, cleanAddress, sendChanges } from './link';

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
    expect(Object.keys(buildDocs([round('a', 2)], clubs)).sort()).toEqual(['clubs', 'round:a', 'stats']);
    expect(JSON.parse(buildDocs([round('a', null)], clubs, { centerYards: 150 }).now!)).toMatchObject({
      hole: 1,
      distancesFromHere: { centerYards: 150 },
    });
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
