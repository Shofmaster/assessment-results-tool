/**
 * Client-side-only store for customer document-server secrets (API key / bearer / basic
 * password). Kept in IndexedDB, per browser, and NEVER synced to Convex or Google Drive.
 * Only the non-secret base URL + auth type live server-side (the `documentSources` table).
 */

import { idbDelete, idbGet, idbPut, type KeyValueStore } from './keyValueIdb';

const SECRETS_STORE: KeyValueStore = {
  dbName: 'aviation-server-credentials',
  storeName: 'secrets',
};

export function getServerCredential(sourceId: string): Promise<string | undefined> {
  return idbGet<string>(SECRETS_STORE, sourceId);
}

export function setServerCredential(sourceId: string, secret: string): Promise<void> {
  return idbPut(SECRETS_STORE, sourceId, secret);
}

export function deleteServerCredential(sourceId: string): Promise<void> {
  return idbDelete(SECRETS_STORE, sourceId);
}
