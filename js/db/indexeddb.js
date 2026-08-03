// ---------------------------------------------------------------------
// IndexedDB data layer
// ---------------------------------------------------------------------
// Every module reads and writes through this file ONLY. It is the single
// source of truth on-device; Firestore sync (sync.js) is a mirror that
// pushes/pulls from here, never the other way round. This is what makes
// the app fully usable with zero network connectivity.

const DB_NAME = 'eknomix-erp';
const DB_VERSION = 3;

const STORES = [
  { name: 'companies',     keyPath: 'id' },
  { name: 'ledgers',       keyPath: 'id', indexes: [['group', 'group'], ['name', 'name']] },
  { name: 'customers',     keyPath: 'id', indexes: [['name', 'name']] },
  { name: 'suppliers',     keyPath: 'id', indexes: [['name', 'name']] },
  { name: 'items',         keyPath: 'id', indexes: [['name', 'name'], ['code', 'code']] },
  { name: 'costCentres',   keyPath: 'id' },
  { name: 'jobs',          keyPath: 'id' },
  { name: 'salesmen',      keyPath: 'id' },
  { name: 'invoices',      keyPath: 'id', indexes: [['date', 'date'], ['customerId', 'customerId'], ['status', 'status']] },
  { name: 'quotations',    keyPath: 'id', indexes: [['date', 'date'], ['status', 'status'], ['customerId', 'customerId']] },
  { name: 'purchases',     keyPath: 'id', indexes: [['date', 'date'], ['supplierId', 'supplierId'], ['status', 'status']] },
  { name: 'receipts',      keyPath: 'id', indexes: [['date', 'date'], ['customerId', 'customerId']] },
  { name: 'payments',      keyPath: 'id', indexes: [['date', 'date'], ['supplierId', 'supplierId']] },
  { name: 'expenses',      keyPath: 'id', indexes: [['date', 'date']] },
  { name: 'incomes',       keyPath: 'id', indexes: [['date', 'date']] },
  { name: 'journals',      keyPath: 'id', indexes: [['date', 'date']] },
  { name: 'journalLines',  keyPath: 'id', indexes: [['journalId', 'journalId'], ['ledgerId', 'ledgerId'], ['date', 'date']] },
  { name: 'employees',     keyPath: 'id' },
  { name: 'payrollEmployees', keyPath: 'id' },
  { name: 'payslips',      keyPath: 'id', indexes: [['employeeId', 'employeeId'], ['period', 'period']] },
  { name: 'recurringTemplates', keyPath: 'id', indexes: [['nextDueDate', 'nextDueDate'], ['active', 'active']] },
  { name: 'counters',      keyPath: 'id' },
  { name: 'settings',      keyPath: 'id' },
  { name: 'syncQueue',     keyPath: 'id', indexes: [['status', 'status']] },
  { name: 'auditLog',      keyPath: 'id', indexes: [['date', 'date']] }
];

let dbPromise = null;
let backend = null; // 'idb' | 'memory' — decided once, on first access
const memoryStores = {}; // storeName -> Map(id -> record), used when IndexedDB is unavailable/blocked

function getMemoryStore(storeName) {
  if (!memoryStores[storeName]) memoryStores[storeName] = new Map();
  return memoryStores[storeName];
}

/**
 * Opens IndexedDB with a hard timeout. Some browsers/contexts (notably
 * Safari, and Chrome in certain file:// or privacy-restricted contexts)
 * either throw a SecurityError or simply let the open request hang
 * forever with no success/error callback ever firing. Either way we must
 * not let the whole app hang on "Loading…" — fall back to an in-memory
 * store (no persistence across reloads, but the app stays usable) and
 * surface a visible warning instead of a silent freeze.
 */
function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    let settled = false;
    const fallbackTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      backend = 'memory';
      console.warn('IndexedDB did not respond in time — falling back to in-memory storage (data will not persist). Serve this app over http/https instead of file:// for full offline storage.');
      window.dispatchEvent(new CustomEvent('eknomix-storage-fallback'));
      resolve(null);
    }, 2500);

    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        STORES.forEach((s) => {
          if (!db.objectStoreNames.contains(s.name)) {
            const store = db.createObjectStore(s.name, { keyPath: s.keyPath });
            (s.indexes || []).forEach(([idxName, keyPath]) => store.createIndex(idxName, keyPath, { unique: false }));
          }
        });
      };
      req.onsuccess = () => {
        if (settled) return;
        settled = true;
        clearTimeout(fallbackTimer);
        backend = 'idb';
        resolve(req.result);
      };
      req.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(fallbackTimer);
        backend = 'memory';
        console.warn('IndexedDB open failed — falling back to in-memory storage:', req.error);
        window.dispatchEvent(new CustomEvent('eknomix-storage-fallback'));
        resolve(null);
      };
    } catch (err) {
      // Some browsers throw synchronously (e.g. SecurityError on file:// origins).
      if (settled) return;
      settled = true;
      clearTimeout(fallbackTimer);
      backend = 'memory';
      console.warn('IndexedDB threw on open — falling back to in-memory storage:', err);
      window.dispatchEvent(new CustomEvent('eknomix-storage-fallback'));
      resolve(null);
    }
  });
  return dbPromise;
}

function tx(storeName, mode) {
  return openDB().then((db) => (backend === 'idb' ? db.transaction(storeName, mode).objectStore(storeName) : null));
}

function uuid() {
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
}

// Tracks who's "logged in" (via Users & Roles) so every write can be attributed.
// Set once at boot and again on every user switch — see app.js.
let _currentUserRef = null;
function setCurrentUserContext(user) { _currentUserRef = user; }

/** Insert/update a record. Auto-assigns id + timestamps + createdBy/updatedBy if missing. Queues for sync unless opts.noSync. */
async function put(storeName, record, opts = {}) {
  const now = new Date().toISOString();
  if (!record.id) record.id = uuid();
  record.updatedAt = now;
  if (!record.createdAt) record.createdAt = now;
  if (_currentUserRef) {
    if (!record.createdBy) record.createdBy = _currentUserRef.name;
    record.updatedBy = _currentUserRef.name;
  }

  const store = await tx(storeName, 'readwrite');
  if (backend === 'memory') {
    getMemoryStore(storeName).set(record.id, record);
  } else {
    await new Promise((res, rej) => {
      const r = store.put(record);
      r.onsuccess = res; r.onerror = () => rej(r.error);
    });
  }
  if (!opts.noSync) await enqueueSync(storeName, record.id, 'upsert', record);
  return record;
}

async function get(storeName, id) {
  const store = await tx(storeName, 'readonly');
  if (backend === 'memory') return getMemoryStore(storeName).get(id) || null;
  return new Promise((res, rej) => {
    const r = store.get(id);
    r.onsuccess = () => res(r.result || null);
    r.onerror = () => rej(r.error);
  });
}

async function getAll(storeName) {
  const store = await tx(storeName, 'readonly');
  if (backend === 'memory') return Array.from(getMemoryStore(storeName).values());
  return new Promise((res, rej) => {
    const r = store.getAll();
    r.onsuccess = () => res(r.result || []);
    r.onerror = () => rej(r.error);
  });
}

async function getByIndex(storeName, indexName, value) {
  const store = await tx(storeName, 'readonly');
  if (backend === 'memory') {
    return Array.from(getMemoryStore(storeName).values()).filter((rec) => rec[indexName] === value);
  }
  return new Promise((res, rej) => {
    const idx = store.index(indexName);
    const r = idx.getAll(value);
    r.onsuccess = () => res(r.result || []);
    r.onerror = () => rej(r.error);
  });
}

async function remove(storeName, id, opts = {}) {
  const store = await tx(storeName, 'readwrite');
  if (backend === 'memory') {
    getMemoryStore(storeName).delete(id);
  } else {
    await new Promise((res, rej) => {
      const r = store.delete(id);
      r.onsuccess = res; r.onerror = () => rej(r.error);
    });
  }
  if (!opts.noSync) await enqueueSync(storeName, id, 'delete', null);
}

function storageBackend() { return backend; }

async function enqueueSync(storeName, docId, op, payload) {
  const store = await tx('syncQueue', 'readwrite');
  const entry = {
    id: uuid(), store: storeName, docId, op, payload,
    status: 'pending', queuedAt: new Date().toISOString()
  };
  if (backend === 'memory') {
    getMemoryStore('syncQueue').set(entry.id, entry);
    return entry;
  }
  return new Promise((res, rej) => {
    const r = store.put(entry);
    r.onsuccess = res; r.onerror = () => rej(r.error);
  });
}

async function logAudit(action, detail) {
  return put('auditLog', { action, detail, date: new Date().toISOString() }, { noSync: true });
}

export const localDB = { openDB, put, get, getAll, getByIndex, remove, uuid, logAudit, storageBackend, setCurrentUserContext };
