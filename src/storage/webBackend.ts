import type { Backend, Doc } from './backend';

const TABLE = 'docs';

function open(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(TABLE, { keyPath: ['collection', 'id'] });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Browser storage, used for development and automated checks. */
export function webBackend(name = 'claude-caddie'): Backend {
  const db = open(name);
  return {
    async loadAll() {
      const request = (await db).transaction(TABLE).objectStore(TABLE).getAll();
      return new Promise<Doc[]>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result as Doc[]);
        request.onerror = () => reject(request.error);
      });
    },
    async apply({ puts, deletes }) {
      const tx = (await db).transaction(TABLE, 'readwrite', { durability: 'strict' });
      const table = tx.objectStore(TABLE);
      for (const { collection, id } of deletes) table.delete([collection, id]);
      for (const { collection, id, json } of puts) table.put({ collection, id, json });
      return new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    },
  };
}
