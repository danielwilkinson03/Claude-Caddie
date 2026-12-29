import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { store } from '../storage/store';
import { answer, checkSuggestions } from './suggestions';
import * as link from './link';

vi.mock('./link', { spy: true });

// Made-up advice. The service is played by `waiting`.
let waiting: { id: string; kind: string; text: string }[];
let online: boolean;
const told: string[][] = [];
const focus = (id: string, text = 'Tee shots') => ({ id, kind: 'focus', text, courseId: null, hole: null });

beforeEach(async () => {
  await store.open();
  for (const { id } of store.list('advice')) await store.delete('advice', id);
  online = true;
  told.length = 0;
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => void saved.set(k, v),
  });
  vi.spyOn(link, 'askService').mockImplementation(async (method, _path, body) => {
    if (!online) throw new link.LinkProblem('No signal');
    if (method === 'GET') return { suggestions: waiting };
    const { ids } = body as { ids: string[] };
    told.push(ids);
    waiting = waiting.filter((s) => !ids.includes(s.id));
    return {};
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('saves nothing until he keeps it', async () => {
  waiting = [focus('a')];
  expect(await checkSuggestions()).toBe(true);
  expect(store.list('advice')).toEqual([]);
  answer([focus('a') as never], true);
  expect(store.list('advice')).toMatchObject([{ id: 'a', text: 'Tee shots', savedAt: expect.any(Number) }]);
  await vi.waitFor(() => expect(told).toEqual([['a']]));
});

it('remembers his answer without signal, and tells the service later', async () => {
  waiting = [focus('a'), focus('b')];
  await checkSuggestions();
  online = false;
  answer([focus('a') as never], true);
  answer([focus('b') as never], false);
  await vi.waitFor(() => expect(localStorage.getItem('claude-answered')).toContain('a'));
  expect(await checkSuggestions()).toBe(false);
  expect(store.list('advice').map((a) => a.id)).toEqual(['a']);
  online = true;
  await checkSuggestions();
  expect(waiting).toEqual([]);
  expect(told).toHaveLength(1);
  expect(told[0]!.sort()).toEqual(['a', 'b']);
});

it('keeps one focus at a time', async () => {
  answer([focus('a') as never], true);
  answer([focus('b', 'Short putts') as never], true);
  expect(store.list('advice').map((a) => a.text)).toEqual(['Short putts']);
  await vi.waitFor(() => expect(told.flat().sort()).toEqual(['a', 'b']));
});

it('leaves the copy on the service when the phone could not save', async () => {
  waiting = [focus('full')];
  await checkSuggestions();
  const save = vi.spyOn(store, 'putAll').mockRejectedValue(new Error('disk full'));
  answer([focus('full') as never], true);
  await checkSuggestions();
  expect(told).toEqual([]);
  expect(waiting).toHaveLength(1);
  save.mockRestore();
});
