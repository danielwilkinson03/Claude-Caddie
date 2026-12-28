import { registerPlugin } from '@capacitor/core';
import type { Backend, Changes, Doc } from './backend';

interface DocStorePlugin {
  loadAll(): Promise<{ docs: Doc[] }>;
  apply(changes: Changes): Promise<void>;
}

const DocStore = registerPlugin<DocStorePlugin>('DocStore');

/** SQLite on the phone (android/.../DocStorePlugin.java). Browser storage can be evicted by Android; this can't. */
export const nativeBackend: Backend = {
  loadAll: async () => (await DocStore.loadAll()).docs,
  apply: (changes) => DocStore.apply(changes),
};
