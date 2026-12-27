// Local data store: every collection lives in IndexedDB on this device and is mirrored in memory.
// All writes go through put/remove so a sync adapter (Firebase, added later) can hook in one place.
import { uid } from './util.js';

export const COLLECTIONS = ['accounts', 'categories', 'budgets', 'txns', 'income', 'transfers', 'funds', 'contributions',
  'lots', 'securities', 'snapshots', 'car', 'rules', 'imports', 'paystubs', 'k401', 'settings'];

const DB_NAME = 'finance-hub', VERSION = 2;
let db; const mem = {}, gone = {}; // gone: ids deleted on this device and when, so an old cloud copy can't bring them back
const listeners = new Set(); let syncHook = null;

function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

export async function open() {
  const r = indexedDB.open(DB_NAME, VERSION);
  r.onupgradeneeded = () => { for (const c of COLLECTIONS) if (!r.result.objectStoreNames.contains(c)) r.result.createObjectStore(c, { keyPath: 'id' }); };
  db = await req(r);
  for (const c of COLLECTIONS) {
    const all = (await req(db.transaction(c).objectStore(c).getAll())).map((d) => (d._json ? JSON.parse(d._json) : d)); // _json: see encode() in sync.js
    mem[c] = new Map(all.filter((d) => !d.deleted).map((d) => [d.id, d]));
    gone[c] = new Map(all.filter((d) => d.deleted).map((d) => [d.id, d.updatedAt || 0]));
  }
  try { await navigator.storage?.persist?.(); } catch { /* not critical */ }
}

export const all = (c) => [...mem[c].values()];
export const get = (c, id) => mem[c].get(id);
export const setting = (id, fallback = {}) => mem.settings.get(id)?.value ?? fallback;
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function setSyncHook(fn) { syncHook = fn; }
const notify = () => listeners.forEach((fn) => fn());

// When this device last changed a record (deleted ones included); -1 if it has never seen it.
export const version = (c, id) => { const d = mem[c].get(id); return d ? d.updatedAt || 0 : gone[c].get(id) ?? -1; };
const keep = (os, c, d) => { os.put(d); if (d.deleted) { mem[c].delete(d.id); gone[c].set(d.id, d.updatedAt || 0); } else { mem[c].set(d.id, d); gone[c].delete(d.id); } };
// Always later than the version it replaces, even if another device's clock runs ahead.
const stamp = (c, d, now) => { d.updatedAt = Math.max(now, version(c, d.id) + 1); return d; };
const finish = (tx) => new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = tx.onabort = () => rej(tx.error); });

export async function putMany(c, docs, { silent } = {}) {
  if (!docs.length) return;
  const tx = db.transaction(c, 'readwrite'), os = tx.objectStore(c), now = Date.now();
  for (const d of docs) { d.id ||= uid(); keep(os, c, stamp(c, d, now)); }
  await finish(tx);
  syncHook?.(c, docs);
  if (!silent) notify();
}
// Apply documents that came from the cloud: keep their timestamps, don't echo them back, newest version wins.
export async function applyRemote(c, docs) {
  const fresh = docs.filter((d) => (d.updatedAt || 0) > version(c, d.id));
  if (!fresh.length) return 0;
  const tx = db.transaction(c, 'readwrite'), os = tx.objectStore(c);
  for (const d of fresh) keep(os, c, d);
  await finish(tx);
  notify(); return fresh.length;
}
// Everything stored on this device, including deletion markers (compared with the cloud on every connect).
export async function rawAll(c) { return req(db.transaction(c).objectStore(c).getAll()); }

export const rawGet = (c, id) => req(db.transaction(c).objectStore(c).get(id));
// For joining an account that already has data: drop records without leaving a deletion marker, and mark the rest of a
// collection as oldest so the account's own copy wins wherever it has one.
export async function forget(c, ids) {
  const tx = db.transaction(c, 'readwrite'); for (const id of ids) { tx.objectStore(c).delete(id); mem[c].delete(id); gone[c].delete(id); }
  await finish(tx); notify();
}
export async function demote(c) {
  const tx = db.transaction(c, 'readwrite'); for (const d of all(c)) { d.updatedAt = 0; tx.objectStore(c).put(d); }
  await finish(tx);
}

export const put = (c, doc) => putMany(c, [doc]).then(() => doc);
export const remove = (c, id) => putMany(c, [{ ...(get(c, id) || { id }), deleted: true }]);
export const removeMany = (c, ids) => putMany(c, ids.map((id) => ({ ...(get(c, id) || { id }), deleted: true })));
export const saveSetting = (id, value) => put('settings', { id, value });

export async function clearAll() {
  const tx = db.transaction(COLLECTIONS, 'readwrite');
  for (const c of COLLECTIONS) { tx.objectStore(c).clear(); mem[c] = new Map(); gone[c] = new Map(); }
  await new Promise((res) => { tx.oncomplete = res; });
  notify();
}

export function exportAll() {
  const out = { app: 'finance-hub', version: 1, exportedAt: new Date().toISOString(), data: {} };
  for (const c of COLLECTIONS) out.data[c] = all(c);
  return out;
}
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const same = (a, b) => canon({ ...a, updatedAt: 0 }) === canon({ ...b, updatedAt: 0 });
// Make everything exactly match a backup. Records added since then are marked deleted (not just dropped), so the
// cloud and the other devices go back too. All or nothing: one transaction covers every collection.
export async function importAll(json) {
  if (json?.app !== 'finance-hub' || !json.data) throw new Error('This is not a Finance Hub export file.');
  const now = Date.now(), changes = {};
  for (const c of COLLECTIONS) {
    const docs = (json.data[c] || []).filter((d) => d?.id != null), ids = new Set(docs.map((d) => d.id));
    changes[c] = [...docs.filter((d) => { const cur = mem[c].get(d.id); return !cur || !same(cur, d); }).map((d) => ({ ...d })),
      ...all(c).filter((d) => !ids.has(d.id)).map((d) => ({ ...d, deleted: true }))];
  }
  const tx = db.transaction(COLLECTIONS, 'readwrite');
  for (const c of COLLECTIONS) for (const d of changes[c]) keep(tx.objectStore(c), c, stamp(c, d, now));
  await finish(tx);
  for (const c of COLLECTIONS) if (changes[c].length) syncHook?.(c, changes[c]);
  notify();
}
