// Automatic backups in the cloud. Sync is a mirror, so a mistake is copied everywhere within seconds; these are dated
// copies to go back to. Once a day (the first time the app is open and fully synced) the whole database is compressed and
// saved to users/<your id>/backups/<date>, split into parts because a Firestore document can't exceed 1 MB.
// Another copy is made before an import and before a restore. Everything fits in Firebase's free plan.
import * as S from './store.js';
import * as sync from './sync.js';
import { today } from './util.js';

const KEEP_DAILY = 30, KEEP_OTHER = 10, PART = 900_000, MAX = 9_000_000; // one Firestore write can carry about 10 MB
const store = { get: () => { try { return JSON.parse(localStorage.getItem('cloudBackup')); } catch { return null; } }, set: (v) => { try { localStorage.setItem('cloudBackup', JSON.stringify(v)); } catch { /* private mode */ } } };
let error = null, running = false, lastTry = 0, lastImport = 0;

// The newest automatic backup this device knows of for the signed-in account: { uid, date, at }, or null.
export const lastCloudBackup = () => { const c = sync.cloud(), v = store.get(); return v && c && v.uid === c.uid ? v : null; };
export const cloudBackupError = () => error;

const within = (p, ms, msg) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
async function pack(text) {
  const raw = new TextEncoder().encode(text);
  return typeof CompressionStream === 'undefined' ? { enc: 'plain', bytes: raw } : { enc: 'gzip', bytes: await pipe(raw, new CompressionStream('gzip')) };
}
async function unpack(enc, bytes) {
  if (enc === 'gzip' && typeof DecompressionStream === 'undefined') throw new Error('This browser is too old to open the backup. Update it, or restore on another device.');
  return new TextDecoder().decode(enc === 'gzip' ? await pipe(bytes, new DecompressionStream('gzip')) : bytes);
}
const col = (c) => c.f.collection(c.fs, 'users', c.uid, 'backups');
const partRef = (c, id, i) => c.f.doc(c.fs, 'users', c.uid, 'backups', id, 'parts', String(i));

// Everything needed is copied before the first await, so later edits can't slip into the backup.
async function save(kind, id) {
  const c = sync.cloud(); if (!c) throw new Error('Sign in first.');
  const text = JSON.stringify(S.exportAll()), at = Date.now(), counts = { txns: S.all('txns').length, accounts: S.all('accounts').length, lots: S.all('lots').length };
  const { enc, bytes } = await pack(text);
  if (bytes.length > MAX) throw new Error('Your data is too large for an automatic backup.');
  const parts = Math.ceil(bytes.length / PART), batch = c.f.writeBatch(c.fs);
  batch.set(c.f.doc(col(c), id), { id, kind, at, date: today(), counts, enc, parts, size: bytes.length });
  for (let i = 0; i < parts; i++) batch.set(partRef(c, id, i), { data: c.f.Bytes.fromUint8Array(bytes.slice(i * PART, (i + 1) * PART)) });
  await within(batch.commit(), 45_000, 'The connection is too slow to save a backup.');
}
export async function listBackups() {
  const c = sync.cloud(); if (!c) throw new Error('Sign in to see your past versions.');
  const snap = await within(c.f.getDocsFromServer(col(c)), 20_000, 'Couldn\'t reach the cloud. Check your connection.');
  return snap.docs.map((d) => d.data()).sort((a, b) => b.at - a.at);
}
async function prune(list) {
  const c = sync.cloud(); if (!c) return;
  const old = [...list.filter((b) => b.kind === 'daily').slice(KEEP_DAILY), ...list.filter((b) => b.kind !== 'daily').slice(KEEP_OTHER)];
  for (const b of old) {
    const batch = c.f.writeBatch(c.fs);
    for (let i = 0; i < b.parts; i++) batch.delete(partRef(c, b.id, i));
    batch.delete(c.f.doc(col(c), b.id));
    await batch.commit();
  }
}

// Called whenever sync settles. Does nothing if today's copy exists (made by any device) or there is nothing to save.
export async function daily() {
  const c = sync.cloud(), day = today();
  if (!c || running || sync.syncState().status !== 'on' || lastCloudBackup()?.date === day || !S.all('accounts').length || Date.now() - lastTry < 60_000) return;
  running = true; lastTry = Date.now();
  try {
    let list = await listBackups();
    if (sync.cloud()?.uid !== c.uid || sync.syncState().status === 'signed-out') return;
    if (!list.some((b) => b.id === day)) { await save('daily', day); list = await listBackups(); }
    store.set({ uid: c.uid, date: day, at: list.find((b) => b.id === day)?.at || Date.now() }); error = null;
    await prune(list);
  } catch (e) { console.error(e); error = e.code === 'permission-denied' ? 'Firebase refused it. Check that your email is in the Firestore rules.' : e.message; }
  finally { running = false; }
}

const extraId = () => `${today()}-${Date.now().toString(36)}`;
// Before an import: save in the background, at most once every 10 minutes (one session of importing many files is one mistake to undo).
export function beforeImport() {
  if (!sync.cloud() || !['on', 'saving'].includes(sync.syncState().status) || !S.all('accounts').length || Date.now() - lastImport < 10 * 60_000) return;
  lastImport = Date.now();
  save('import', extraId()).catch((e) => { console.error(e); lastImport = 0; });
}
// Before replacing everything: the current version must be safely saved first, or this throws.
export const beforeRestore = () => save('restore', extraId());

export async function restore(b) {
  const c = sync.cloud(); if (!c) throw new Error('Sign in first.');
  if (!['on', 'saving'].includes(sync.syncState().status)) throw new Error('Wait until sync has finished, then try again.');
  const parts = await within(Promise.all(Array.from({ length: b.parts }, (_, i) => c.f.getDocFromServer(partRef(c, b.id, i)))), 45_000, 'The connection is too slow. Nothing was changed.');
  if (parts.some((p) => !p.exists())) throw new Error('This version is incomplete, so it can\'t be restored. Nothing was changed.');
  const chunks = parts.map((p) => p.data().data.toUint8Array()), bytes = new Uint8Array(chunks.reduce((n, x) => n + x.length, 0));
  let at = 0; for (const x of chunks) { bytes.set(x, at); at += x.length; }
  const json = JSON.parse(await unpack(b.enc, bytes));
  await beforeRestore();
  if (sync.cloud()?.uid !== c.uid) throw new Error('You were signed out. Nothing was changed.');
  await S.importAll(json);
}
