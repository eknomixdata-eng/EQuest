// ---------------------------------------------------------------------
// Offline -> Online sync engine
// ---------------------------------------------------------------------
// Strategy: every local write already lands in IndexedDB immediately
// (see indexeddb.js) and drops a row into `syncQueue`. This module's only
// job is to drain that queue into Firestore, in order, whenever:
//   1. the browser reports `online`, AND
//   2. Firebase has actually been configured (firebase-config.js).
// Conflict rule: last-write-wins by `updatedAt`, which is sufficient for
// a single-office / small-team deployment. For heavier multi-branch
// concurrent editing, swap this for a vector-clock or CRDT merge.
import { localDB } from './indexeddb.js';
import { getFirebase, isConfigured } from '../firebase-config.js';

let flushing = false;
const listeners = new Set();

export function onSyncStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(status) { listeners.forEach((fn) => fn(status)); }

export function syncAvailable() {
  return isConfigured() && navigator.onLine;
}

export async function flushSyncQueue() {
  if (flushing) return;
  if (!syncAvailable()) { emit({ state: 'offline' }); return; }

  flushing = true;
  emit({ state: 'syncing' });
  try {
    const fb = await getFirebase();
    if (!fb) { emit({ state: 'offline' }); return; }
    const { db, mods } = fb;
    const { doc, setDoc, deleteDoc, collection } = mods.fsMod;

    const queue = (await localDB.getAll('syncQueue')).filter((q) => q.status === 'pending');
    for (const item of queue) {
      try {
        const ref = doc(collection(db, item.store), item.docId);
        if (item.op === 'delete') {
          await deleteDoc(ref);
        } else {
          await setDoc(ref, item.payload, { merge: true });
        }
        await localDB.remove('syncQueue', item.id, { noSync: true });
      } catch (err) {
        console.warn('Sync item failed, will retry later:', item.store, item.docId, err);
        // Leave it pending; next flush retries.
      }
    }
    emit({ state: 'online', lastSync: new Date().toISOString() });
  } finally {
    flushing = false;
  }
}

/** Pulls remote changes down into IndexedDB (call on login / app start when online). */
export async function pullFromRemote(companyId) {
  if (!syncAvailable()) return;
  const fb = await getFirebase();
  if (!fb) return;
  const { db, mods } = fb;
  const { collection, getDocs } = mods.fsMod;
  const stores = ['ledgers', 'customers', 'suppliers', 'items', 'invoices', 'journals', 'journalLines', 'costCentres', 'jobs', 'salesmen', 'employees'];
  for (const storeName of stores) {
    try {
      const snap = await getDocs(collection(db, storeName));
      for (const d of snap.docs) {
        await localDB.put(storeName, { ...d.data(), id: d.id }, { noSync: true });
      }
    } catch (err) {
      console.warn('Pull failed for', storeName, err);
    }
  }
}

export function initSyncListeners() {
  window.addEventListener('online', () => flushSyncQueue());
  window.addEventListener('offline', () => emit({ state: 'offline' }));
  navigator.serviceWorker && navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'FLUSH_SYNC_QUEUE') flushSyncQueue();
  });
  // Try an initial flush + periodic retry every 30s while online.
  if (syncAvailable()) flushSyncQueue();
  setInterval(() => { if (syncAvailable()) flushSyncQueue(); }, 30000);
}

/** Registers a background sync request so the OS wakes the SW on reconnect. */
export async function requestBackgroundSync() {
  try {
    const reg = await navigator.serviceWorker.ready;
    if ('sync' in reg) await reg.sync.register('eknomix-sync-queue');
  } catch (e) { /* Background Sync unsupported (e.g. iOS Safari) — periodic flush covers it */ }
}
