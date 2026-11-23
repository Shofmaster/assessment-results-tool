/**
 * Minimal key/value helpers over a single-object-store IndexedDB database.
 * Each call opens the database, runs one transaction, and closes it again.
 */

export interface KeyValueStore {
  dbName: string;
  storeName: string;
}

function openStore({ dbName, storeName }: KeyValueStore): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(storeName)) {
        req.result.createObjectStore(storeName);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbGet<T>(store: KeyValueStore, key: string): Promise<T | undefined> {
  const db = await openStore(store);
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(store.storeName, 'readonly');
      const req = tx.objectStore(store.storeName).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function writeTransaction(
  store: KeyValueStore,
  write: (objectStore: IDBObjectStore) => void,
): Promise<void> {
  const db = await openStore(store);
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store.storeName, 'readwrite');
      write(tx.objectStore(store.storeName));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export function idbPut(store: KeyValueStore, key: string, value: unknown): Promise<void> {
  return writeTransaction(store, (objectStore) => objectStore.put(value, key));
}

export function idbDelete(store: KeyValueStore, key: string): Promise<void> {
  return writeTransaction(store, (objectStore) => objectStore.delete(key));
}
