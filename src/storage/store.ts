import { Capacitor } from '@capacitor/core';
import { useSyncExternalStore } from 'react';
import type { Advice, Club, CourseDrawing, CourseNotes, Goal, GreenSlopes, HolePlan, Round, Settings } from '../types';
import type { Backend, Changes, Doc } from './backend';
import { META, migrate, migrations, type Migration } from './migrations';
import { nativeBackend } from './nativeBackend';
import { isUsable } from './validate';
import { webBackend } from './webBackend';

/** Collections with a known shape. Any other name works too and is typed by the caller. */
export interface Collections {
  rounds: Round;
  clubs: Club;
  courseNotes: CourseNotes;
  courseDrawings: CourseDrawing;
  holePlans: HolePlan;
  goals: Goal;
  advice: Advice;
  greenSlopes: GreenSlopes;
  settings: Partial<Settings>;
}

type Value<C extends string> = C extends keyof Collections ? Collections[C] : unknown;

export interface ExportFile {
  app: 'claude-caddie';
  version: number;
  exportedAt: number;
  docs: { collection: string; id: string; value: unknown }[];
}

/**
 * Everything the app saves. Reads are instant, from memory. Writes update memory at once and resolve when the
 * data is on disk; a failed write is reported through `useSaveError`, so callers needn't await.
 * Everything here goes into exports, so never store a key or password in it.
 */
export class Store {
  private data = new Map<string, Map<string, unknown>>();
  private lists = new Map<string, unknown[]>();
  private listeners = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private failed = new Map<string, Doc | null>();
  saveError: string | null = null;

  constructor(
    private backend: Backend,
    private steps: Migration[] = migrations,
  ) {}

  private get version() {
    return this.steps.length + 1;
  }

  async open(): Promise<void> {
    const saved = await this.backend.loadAll();
    const meta = saved.find((d) => d.collection === META.collection);
    let docs = saved.filter((d) => d.collection !== META.collection);
    const from = meta ? (JSON.parse(meta.json) as { version: number }).version : docs.length ? 1 : this.version;
    if (from !== this.version || !meta) {
      const before = docs;
      docs = migrate(docs, from, this.steps);
      const kept = new Set(docs.map(keyOf));
      await this.backend.apply({
        puts: [...docs, this.metaDoc()],
        deletes: before.filter((d) => !kept.has(keyOf(d))).map(({ collection, id }) => ({ collection, id })),
      });
    }
    this.data.clear();
    for (const doc of docs) this.collection(doc.collection).set(doc.id, JSON.parse(doc.json));
    this.changed();
  }

  get<C extends string, T = Value<C>>(collection: C, id: string): T | undefined {
    return this.data.get(collection)?.get(id) as T | undefined;
  }

  /** Same array until something in the collection changes, so it is safe to use in React. */
  list<C extends string, T = Value<C>>(collection: C): T[] {
    let list = this.lists.get(collection);
    if (!list) {
      list = [...(this.data.get(collection)?.values() ?? [])];
      this.lists.set(collection, list);
    }
    return list as T[];
  }

  put<C extends string>(collection: C, id: string, value: Value<C>): Promise<void> {
    return this.putAll([{ collection, id, value }]);
  }

  putAll(items: { collection: string; id: string; value: unknown }[]): Promise<void> {
    const puts = items.map(({ collection, id, value }) => ({ collection, id, json: JSON.stringify(value) }));
    for (const { collection, id, value } of items) this.collection(collection).set(id, value);
    return this.write({ puts, deletes: [] });
  }

  delete(collection: string, id: string): Promise<void> {
    this.collection(collection).delete(id);
    return this.write({ puts: [], deletes: [{ collection, id }] });
  }

  /** Tries again to save anything that failed. */
  retry(): Promise<void> {
    return this.write({ puts: [], deletes: [] });
  }

  exportAll(): ExportFile {
    const docs = [...this.data].flatMap(([collection, items]) =>
      [...items].map(([id, value]) => ({ collection, id, value })),
    );
    return { app: 'claude-caddie', version: this.version, exportedAt: Date.now(), docs };
  }

  /** Adds everything in the file. Matching items are replaced; nothing else is removed. */
  async importAll(file: ExportFile): Promise<number> {
    if (file?.app !== 'claude-caddie' || !Array.isArray(file.docs) || !Number.isInteger(file.version) || file.version < 1)
      throw new Error('This is not a Claude Caddie backup file.');
    const docs = migrate(
      file.docs.map(({ collection, id, value }) => {
        if (typeof collection !== 'string' || typeof id !== 'string' || value === undefined || collection === META.collection)
          throw new Error('This backup file is damaged.');
        return { collection, id, json: JSON.stringify(value) };
      }),
      file.version,
      this.steps,
    );
    const items = docs.map(({ collection, id, json }) => ({ collection, id, value: JSON.parse(json) as unknown }));
    // Checked before anything is saved, because one broken item could stop the app from opening.
    if (!items.every(({ collection, id, value }) => isUsable(collection, id, value)))
      throw new Error('This backup file is damaged.');
    await this.putAll(items);
    return items.length;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private write(changes: Changes): Promise<void> {
    this.changed();
    const run = this.queue.then(async () => {
      // Anything that failed earlier goes first; newer values for the same item win.
      const pending = new Map(this.failed);
      for (const { collection, id } of changes.deletes) pending.set(keyOf({ collection, id }), null);
      for (const doc of changes.puts) pending.set(keyOf(doc), doc);
      const puts: Doc[] = [];
      const deletes: Changes['deletes'] = [];
      for (const [key, doc] of pending) {
        if (doc) puts.push(doc);
        else {
          const [collection, id] = JSON.parse(key) as [string, string];
          deletes.push({ collection, id });
        }
      }
      try {
        await this.backend.apply({ puts, deletes });
        this.failed.clear();
        this.setSaveError(null);
      } catch (error) {
        this.failed = pending;
        this.setSaveError(error instanceof Error ? error.message : String(error));
        throw error;
      }
    });
    this.queue = run.catch(() => undefined);
    // The banner reports failures, so an un-awaited write must not also surface as an unhandled rejection.
    run.catch(() => undefined);
    return run;
  }

  private setSaveError(message: string | null) {
    if (this.saveError === message) return;
    this.saveError = message;
    this.listeners.forEach((l) => l());
  }

  private collection(name: string) {
    let items = this.data.get(name);
    if (!items) this.data.set(name, (items = new Map()));
    return items;
  }

  private changed() {
    this.lists.clear();
    this.listeners.forEach((l) => l());
  }

  private metaDoc(): Doc {
    return { ...META, json: JSON.stringify({ version: this.version }) };
  }
}

const keyOf = (d: { collection: string; id: string }) => JSON.stringify([d.collection, d.id]);

export const store = new Store(Capacitor.isNativePlatform() ? nativeBackend : webBackend());

export function useList<C extends string, T = Value<C>>(collection: C): T[] {
  return useSyncExternalStore(store.subscribe, () => store.list<C, T>(collection));
}

export function useDoc<C extends string, T = Value<C>>(collection: C, id: string | null): T | undefined {
  return useSyncExternalStore(store.subscribe, () => (id === null ? undefined : store.get<C, T>(collection, id)));
}

export function useSaveError(): string | null {
  return useSyncExternalStore(store.subscribe, () => store.saveError);
}

export const newId = () => crypto.randomUUID();
