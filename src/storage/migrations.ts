import type { Doc } from './backend';

/**
 * How saved data moves from one app version to the next.
 *
 * To change how anything is stored: append a function that turns the previous shape into the new one, and add a
 * test that upgrades test/fixtures/saved-v<previous>.json. Never edit or remove an existing entry.
 * migrations[0] upgrades version 1 to version 2, and so on.
 */
export type Migration = (docs: Doc[]) => Doc[];

export const migrations: Migration[] = [
  // Version 2 adds optional details (fairways, mishits, tee ratings, weather) and course notes. Nothing saved before
  // changes, but the new number stops an older app from opening data it doesn't understand.
  (docs) => docs,
  // Version 3 adds hole plans from the course preview. Nothing saved before changes.
  (docs) => docs,
  // Version 4 adds first putts, spots tapped on the map, flags, round notes, groups, a goal, Claude's advice, green
  // slopes and settings. Nothing saved before changes.
  (docs) => docs,
  // Version 5 adds holes placed on the aerial photo, and downloaded courses with no holes on the map. Nothing saved
  // before changes.
  (docs) => docs,
];

export const META = { collection: 'meta', id: 'schema' } as const;

export class NewerDataError extends Error {
  constructor() {
    super('This data was saved by a newer version of the app. Install the latest version to open it.');
  }
}

/** Returns upgraded documents. */
export function migrate(docs: Doc[], from: number, steps: Migration[] = migrations): Doc[] {
  const current = steps.length + 1;
  if (from > current) throw new NewerDataError();
  return steps.slice(from - 1).reduce((acc, step) => step(acc), docs);
}
