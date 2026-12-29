import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import saved from '../../test/fixtures/saved-v1.json';
import savedV2 from '../../test/fixtures/saved-v2.json';
import savedV3 from '../../test/fixtures/saved-v3.json';
import savedV4 from '../../test/fixtures/saved-v4.json';
import { shotLength, totals } from '../round/round';
import type { Backend, Doc } from './backend';
import { migrate, NewerDataError, type Migration } from './migrations';
import { Store, type ExportFile } from './store';
import { webBackend } from './webBackend';

const club = (id: string, name = id) => ({ id, name, carryYards: null, order: 0 });
let next = 0;
const freshName = () => `test-${next++}`;

/** Holds documents in memory, and can be told to fail. */
function fakeBackend(docs: Doc[] = []): Backend & { docs: Doc[]; fail: boolean } {
  const backend = {
    docs,
    fail: false,
    loadAll: async () => [...backend.docs],
    apply: async ({ puts, deletes }: Parameters<Backend['apply']>[0]) => {
      if (backend.fail) throw new Error('disk full');
      const gone = [...puts, ...deletes];
      backend.docs = backend.docs.filter((d) => !gone.some((g) => g.collection === d.collection && g.id === d.id));
      backend.docs.push(...puts);
    },
  };
  return backend;
}

const v1Docs = (): Doc[] => [
  { collection: 'meta', id: 'schema', json: '{"version":1}' },
  ...saved.docs.map(({ collection, id, value }) => ({ collection, id, json: JSON.stringify(value) })),
];

describe('saving', () => {
  it('keeps everything after the app is closed and reopened', async () => {
    const name = freshName();
    const first = new Store(webBackend(name));
    await first.open();
    void first.put('clubs', 'a', club('a'));
    void first.put('clubs', 'b', club('b'));
    void first.put('clubs', 'a', club('a', 'renamed'));
    await first.delete('clubs', 'b');

    const second = new Store(webBackend(name));
    await second.open();
    expect(second.list('clubs')).toEqual([club('a', 'renamed')]);
  });

  it('reports a failed save, keeps it, and saves it with the next change', async () => {
    const backend = fakeBackend();
    const store = new Store(backend);
    await store.open();
    backend.fail = true;
    await expect(store.put('clubs', 'a', club('a'))).rejects.toThrow('disk full');
    expect(store.saveError).toBe('disk full');
    expect(store.get('clubs', 'a')).toEqual(club('a'));

    backend.fail = false;
    await store.put('clubs', 'b', club('b'));
    expect(store.saveError).toBeNull();
    expect(backend.docs.map((d) => d.id).sort()).toEqual(['a', 'b', 'schema']);
  });

  it('does not bring back something deleted after its save failed', async () => {
    const backend = fakeBackend();
    const store = new Store(backend);
    await store.open();
    backend.fail = true;
    await store.put('clubs', 'a', club('a')).catch(() => undefined);
    backend.fail = false;
    await store.delete('clubs', 'a');
    expect(backend.docs.map((d) => d.id)).toEqual(['schema']);
  });

  it('gives React the same list until something changes', async () => {
    const store = new Store(fakeBackend());
    await store.open();
    const before = store.list('clubs');
    expect(store.list('clubs')).toBe(before);
    const heard = vi.fn();
    store.subscribe(heard);
    await store.put('clubs', 'a', club('a'));
    expect(heard).toHaveBeenCalled();
    expect(store.list('clubs')).not.toBe(before);
  });
});

describe('updates', () => {
  it('opens data saved by version 1 with every club, round, score and shot', async () => {
    const store = new Store(fakeBackend(v1Docs()));
    await store.open();
    expect(store.list('clubs')).toHaveLength(2);
    const round = store.get('rounds', 'r1')!;
    expect(totals(round)).toEqual({ strokes: 8, toPar: 1, putts: 2, puttHoles: 1, holesScored: 2 });
    expect(round.shots).toHaveLength(2);
    expect(shotLength(round.shots[0]!)).toEqual({ yards: 145 });
  });

  it('changes nothing in version 1 data when moving to the latest version', async () => {
    const backend = fakeBackend(v1Docs());
    await new Store(backend).open();
    expect(backend.docs).toContainEqual({ collection: 'meta', id: 'schema', json: '{"version":5}' });
    for (const doc of v1Docs().slice(1)) expect(backend.docs).toContainEqual(doc);
  });

  it.each([
    [2, savedV2],
    [3, savedV3],
    [4, savedV4],
  ])('changes nothing in version %i data when moving to the latest version', async (version, file) => {
    const before = file.docs.map(({ collection, id, value }) => ({ collection, id, json: JSON.stringify(value) }));
    const backend = fakeBackend([{ collection: 'meta', id: 'schema', json: JSON.stringify({ version }) }, ...before]);
    await new Store(backend).open();
    expect(backend.docs).toContainEqual({ collection: 'meta', id: 'schema', json: '{"version":5}' });
    expect(backend.docs).toHaveLength(before.length + 1);
    for (const doc of before) expect(backend.docs).toContainEqual(doc);
  });

  const rename: Migration = (docs) =>
    docs.map((d) => (d.collection === 'clubs' ? { ...d, json: JSON.stringify({ ...JSON.parse(d.json), loft: null }) } : d));
  const move: Migration = (docs) => docs.map((d) => (d.collection === 'clubs' ? { ...d, collection: 'bag' } : d));

  it('runs each upgrade once, in order, and removes only what an upgrade moved', async () => {
    const backend = fakeBackend(v1Docs());
    await new Store(backend, [rename, move]).open();
    const reopened = new Store(backend, [rename, move]);
    await reopened.open();
    expect(reopened.list('clubs')).toHaveLength(0);
    expect(reopened.list('bag')).toContainEqual({ id: 'c7', name: '7 Iron', carryYards: 140, order: 6, loft: null });
    expect(reopened.list('rounds')).toHaveLength(1);
    expect(backend.docs.find((d) => d.id === 'schema')?.json).toBe('{"version":3}');
  });

  it('leaves the old data alone if an upgrade fails', async () => {
    const backend = fakeBackend(v1Docs());
    const broken: Migration = () => {
      throw new Error('bug');
    };
    await expect(new Store(backend, [broken]).open()).rejects.toThrow('bug');
    expect(backend.docs).toEqual(v1Docs());
  });

  it('refuses data from a newer app instead of damaging it', () => {
    expect(() => migrate([], 5, [])).toThrow(NewerDataError);
  });
});

describe('backups', () => {
  it('restores a version 1 backup without removing other data', async () => {
    const store = new Store(fakeBackend());
    await store.open();
    await store.put('clubs', 'mine', club('mine'));
    expect(await store.importAll(saved as unknown as ExportFile)).toBe(3);
    expect(store.list('clubs')).toHaveLength(3);
    expect(store.list('rounds')).toHaveLength(1);
  });

  it('restores a version 2 backup with fairways, tees, weather and course notes', async () => {
    const store = new Store(fakeBackend());
    await store.open();
    expect(await store.importAll(savedV2 as unknown as ExportFile)).toBe(4);
    expect(store.get('rounds', 'r1')).toMatchObject({ tee: { slope: 128 }, scores: { 1: { fairway: 'left' } } });
    expect(store.get('courseNotes', 'way/1')!.greens[1]).toBeDefined();
  });

  it.each([{ greens: { 1: null } }, { tee: { rating: 'x', slope: 1 } }, { holes: null }])(
    'refuses damaged course notes: %j',
    async (broken) => {
      const store = new Store(fakeBackend());
      await store.open();
      const docs = savedV2.docs.slice(3).map((d) => ({ ...d, value: { ...d.value, ...broken } }));
      await expect(store.importAll({ ...savedV2, docs } as unknown as ExportFile)).rejects.toThrow('damaged');
    },
  );

  it.each([{ tee: 5 }, { spots: null }, { spots: [{ lat: 'x', lon: 1 }] }])('refuses a damaged hole plan: %j', async (broken) => {
    const store = new Store(fakeBackend());
    await store.open();
    const value = { id: '7', tee: null, spots: [{ lat: 0.01, lon: 0.01 }], ...broken };
    const docs = [{ collection: 'holePlans', id: '7', value }];
    await expect(store.importAll({ app: 'claude-caddie', version: 3, exportedAt: 0, docs })).rejects.toThrow('damaged');
  });

  const v4 = (collection: string, id: string, value: unknown) =>
    ({ app: 'claude-caddie', version: 4, exportedAt: 0, docs: [{ collection, id, value }] }) as ExportFile;
  const round = savedV3.docs.find((d) => d.collection === 'rounds')!.value;
  const group = { players: [{ id: 'p', name: 'Sam', strokesGiven: 4 }], scores: { p: { 1: 5 } }, myStrokesGiven: 0, games: ['skins'] };

  it.each([
    ['rounds', 'r1', { ...round, scores: { 1: { strokes: 5, putts: 2, penalties: 0, firstPutt: '10to20' } }, flags: { 1: { lat: 0.01, lon: 0.01 } } }],
    ['rounds', 'r1', { ...round, debrief: { feltGood: 'Putting', costMe: '', howIWas: '' }, group }],
    ['goals', 'current', { id: 'current', kind: 'score', target: 89, focus: 'approach', setAt: 1 }],
    ['advice', 'a', { id: 'a', kind: 'hole', text: 'Lay up.', courseId: 'way/1', hole: 1, savedAt: 1 }],
    ['greenSlopes', 'way/1', { id: 'way/1', format: 1, fetchedAt: 1, greens: { 1: { downhillDeg: 180, percent: 2 }, 2: null } }],
    ['settings', 'app', { volumeButtonMarksShot: true }],
  ])('restores what version 4 adds: %s %s', async (collection, id, value) => {
    const store = new Store(fakeBackend());
    await store.open();
    await store.importAll(v4(collection, id, value));
    expect(store.get(collection, id)).toEqual(value);
  });

  const [a, b, c] = [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.001 }, { lat: 0.001, lon: 0 }];
  const drawing = { id: 'way/1', format: 1, count: 9, holes: { 1: { tee: a, bends: [b], green: [a, b, c] } }, hazards: [{ id: 1, kind: 'water', edge: [a, b, c] }] };
  it('restores holes placed on the photo, and refuses damaged ones', async () => {
    const store = new Store(fakeBackend());
    await store.open();
    const file = (value: unknown) => ({ ...v4('courseDrawings', 'way/1', value), version: 5 });
    await store.importAll(file(drawing));
    expect(store.get('courseDrawings', 'way/1')).toEqual(drawing);
    for (const bad of [{ ...drawing, count: 10 }, { ...drawing, holes: { 1: { tee: a, bends: [], green: [a, b] } } }, { ...drawing, hazards: [{ id: 1, kind: 'tree', edge: [a, b, c] }] }])
      await expect(store.importAll(file(bad))).rejects.toThrow('damaged');
  });

  it.each([
    ['rounds', 'r1', { ...round, scores: { 1: { strokes: 5, putts: 2, penalties: 0, firstPutt: 'long' } } }],
    ['rounds', 'r1', { ...round, flags: { 1: null } }],
    ['rounds', 'r1', { ...round, debrief: {} }],
    ['rounds', 'r1', { ...round, group: { ...group, scores: { p: { 1: 'five' } } } }],
    ['goals', 'current', { id: 'current', kind: 'score', target: null, focus: null, setAt: 1 }],
    ['advice', 'a', { id: 'a', kind: 'hole', savedAt: 1 }],
    ['greenSlopes', 'way/1', { id: 'way/1', format: 1, fetchedAt: 1 }],
    ['settings', 'app', { nextHoleByItself: 'yes' }],
  ])('refuses damaged version 4 data: %s %s', async (collection, id, value) => {
    const store = new Store(fakeBackend());
    await store.open();
    await expect(store.importAll(v4(collection, id, value))).rejects.toThrow('damaged');
  });

  it('round-trips', async () => {
    const store = new Store(fakeBackend(v1Docs()));
    await store.open();
    const copy = new Store(fakeBackend());
    await copy.open();
    await copy.importAll(JSON.parse(JSON.stringify(store.exportAll())));
    expect(copy.exportAll().docs).toEqual(store.exportAll().docs);
  });

  it.each([null, {}, { ...saved.docs[2]!.value, scores: { 1: null } }, { ...saved.docs[2]!.value, currentHole: 99 }])(
    'saves nothing from a backup with a damaged round: %j',
    async (value) => {
      const backend = fakeBackend(v1Docs());
      const store = new Store(backend);
      await store.open();
      const before = [...backend.docs];
      const docs = [{ collection: 'clubs', id: 'new', value: club('new') }, { collection: 'rounds', id: 'r1', value }];
      await expect(store.importAll({ app: 'claude-caddie', version: 1, exportedAt: 0, docs })).rejects.toThrow('damaged');
      expect(backend.docs).toEqual(before);
    },
  );

  it.each([null, {}, { app: 'claude-caddie', version: 1 }, { app: 'claude-caddie', version: 1, docs: [{ id: 'x' }] }])(
    'rejects a file that is not a backup: %j',
    async (file) => {
      const store = new Store(fakeBackend(v1Docs()));
      await store.open();
      await expect(store.importAll(file as unknown as ExportFile)).rejects.toThrow(/backup file/);
      expect(store.list('rounds')).toHaveLength(1);
    },
  );
});
