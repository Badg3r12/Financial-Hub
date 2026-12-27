// Cloud sync through your own free Firebase project (Firestore + email sign-in).
// The app works fully without it; when signed in, every change is copied to users/<your id>/<collection>/<doc>
// and changes made on your other devices flow back in. Firestore queues writes while offline, and every connect
// compares this device with the cloud and uploads anything the cloud is missing (edits made while signed out, say).
import * as S from './store.js';

const KEY = 'firebaseConfig';
let run = 0, live = {}; // live: per collection, whether the cloud has answered and whether uploads are waiting
let fb = null, auth = null, fs = null, user = null, unsubs = [], status = 'off', lastSync = null;
const listeners = new Set();
let slow = null; // still syncing or saving after a minute (no real internet, blocked, or the free daily limit is used up): say so
const setStatus = (s) => {
  const working = s === 'syncing' || s === 'saving';
  if (s === status || (working && status === 'stuck')) return;
  if (!working) { clearTimeout(slow); slow = null; } else slow ||= setTimeout(() => { slow = null; setStatus('stuck'); }, 60_000);
  status = s; listeners.forEach((f) => f());
};
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } } };
export const onStatus = (f) => { listeners.add(f); return () => listeners.delete(f); };
// status: off (not started) | signed-out | syncing | saving | on (everything is in the cloud) | offline | stuck | error
export const syncState = () => ({ status, email: user?.email || null, lastSync, configured: !!getConfig(), syncedBefore: !!ls.get('dataOwner') });

// Your Firebase project, built in so no device needs it pasted. This block only names the project; it is not a password.
// Sign-in and the Firestore rules (only your own account can read or write users/<your id>) are what protect the data.
const BUILT_IN = { apiKey: 'AIzaSyAA0Ri1Ub3zuR4aDTHk31htFbo8j9YHAGI', authDomain: 'finance-hub-52289.firebaseapp.com', projectId: 'finance-hub-52289', appId: '1:87312358002:web:2160b4de401204d21ac0eb' };
export function getConfig() {
  try { localStorage.removeItem(KEY); } catch { /* a config pasted by hand on older versions could be mistyped; never use it */ }
  return BUILT_IN;
}
// Accepts the snippet Firebase shows (const firebaseConfig = { apiKey: "...", ... }) or plain JSON.
export function saveConfig(text) {
  text = text.replace(/[\u201c\u201d\u2018\u2019]/g, '"'); // curly quotes from Notes or Messages
  const pick = (k) => (text.match(new RegExp(`["']?${k}["']?\\s*:\\s*["']([^"']+)["']`)) || [])[1];
  const cfg = { apiKey: pick('apiKey'), authDomain: pick('authDomain'), projectId: pick('projectId'), appId: pick('appId') };
  if (!cfg.apiKey || !cfg.projectId) throw new Error('That doesn\'t look like a Firebase config. Copy the whole firebaseConfig block.');
  localStorage.setItem(KEY, JSON.stringify(cfg)); return cfg;
}
export function forgetConfig() { localStorage.removeItem(KEY); }

async function load() {
  if (fb) return;
  const cfg = getConfig(); if (!cfg) return;
  const [app, a, f] = await Promise.all([import('../vendor/firebase/firebase-app.js'), import('../vendor/firebase/firebase-auth.js'), import('../vendor/firebase/firebase-firestore.js')]);
  const inst = app.initializeApp(cfg);
  auth = a.getAuth(inst);
  fs = f.initializeFirestore(inst, { localCache: f.persistentLocalCache({ tabManager: f.persistentMultipleTabManager() }) });
  fb = { a, f };
}

export async function start() {
  if (!getConfig()) return setStatus('off');
  try { await load(); } catch (e) { console.error(e); return setStatus('error'); }
  fb.a.onAuthStateChanged(auth, (u) => { user = u; if (u) reconnect(); else { stop(); setStatus('signed-out'); } });
}
// After an error, try again when the connection returns or the app comes back to the front.
const retry = () => { if (status !== 'error' && !live.failed) return; if (!fb) start(); else if (user) reconnect(); };
window.addEventListener('online', retry);
document.addEventListener('visibilitychange', () => { if (!document.hidden) retry(); });
// For cloudbackup.js: the signed-in person's part of the database, or null.
export const cloud = () => (fb && user ? { f: fb.f, fs, uid: user.uid } : null);

export async function signIn(email, password, create) {
  await load();
  const fn = create ? fb.a.createUserWithEmailAndPassword : fb.a.signInWithEmailAndPassword;
  await fn(auth, email, password);
}
export async function resetPassword(email) { await load(); await fb.a.sendPasswordResetEmail(auth, email); }
export async function signOutNow() { await load(); await fb.a.signOut(auth); }
// Used by "Erase all data on this device": sign out and drop Firestore's own offline copy too. The cloud keeps its data.
export async function forgetDevice() {
  if (fb) {
    stop(); await fb.a.signOut(auth);
    try { await fb.f.terminate(fs); await fb.f.clearIndexedDbPersistence(fs); } catch (e) { console.warn(e); } // open in another tab
  }
  for (const k of Object.keys(localStorage)) if (k.startsWith('synced-') || k === 'dataOwner' || k === 'cloudBackup') ls.set(k, null);
}

const col = (c) => fb.f.collection(fs, 'users', user.uid, c);
// Firestore refuses undefined values and lists inside lists (the paycheck template has those), so such a record travels as text.
const nested = (v) => !!v && typeof v === 'object' && (Array.isArray(v) ? v.some((x) => Array.isArray(x) || nested(x)) : Object.values(v).some(nested));
const encode = (d) => { const j = JSON.stringify(d); return nested(d) ? { id: d.id, updatedAt: d.updatedAt, ...(d.deleted ? { deleted: true } : {}), _json: j } : JSON.parse(j); };
const decode = (d) => (d._json ? JSON.parse(d._json) : d);
const docId = (id) => String(id).replace(/\//g, '%2F'); // a slash would start a new path; the record keeps its own id inside

// Every batch is handed to Firestore right away (it keeps them on disk while offline); waiting between
// batches would leave the later ones unsaved if the app closed before the first one went through.
async function upload(c, docs) {
  const sent = [];
  for (let i = 0; i < docs.length; i += 400) {
    const batch = fb.f.writeBatch(fs);
    for (const d of docs.slice(i, i + 400)) batch.set(fb.f.doc(col(c), docId(d.id)), encode(d));
    sent.push(batch.commit());
  }
  return Promise.all(sent);
}

// Nothing of the person's own yet: only the starter accounts, categories and settings, which are safe to replace.
const MINE = ['txns', 'lots', 'snapshots', 'budgets', 'contributions', 'income', 'transfers', 'paystubs', 'k401', 'car', 'rules', 'imports', 'securities'];
async function onlyStarter() {
  const { isStarter } = await import('./defaults.js'), pay = S.setting('paycheck');
  return MINE.every((c) => !S.all(c).length) && !pay.net && !pay.k401 && ['accounts', 'categories', 'funds'].every((c) => S.all(c).every((d) => isStarter(c, d)));
}
// Signing in to an account that has data, on a device where something was already entered: keep what was entered, but let
// the account's settings win and leave out starter accounts and categories that nothing uses.
async function prepareMerge() {
  const { isStarter } = await import('./defaults.js');
  await S.demote('settings');
  for (const c of ['funds', 'categories', 'accounts']) {
    const used = JSON.stringify([...MINE, 'funds'].map((k) => S.all(k).map((d) => (k === c ? null : d))));
    await S.forget(c, S.all(c).filter((d) => isStarter(c, d) && !used.includes(`"${d.id}"`)).map((d) => d.id));
  }
}

// This device's data belongs to one account. When someone else signs in, ask before mixing two people's data.
// Returns false when they back out (they're signed out again).
async function claimDevice(me) {
  let owner = null; try { owner = JSON.parse(ls.get('dataOwner')); } catch { /* damaged: treat as unknown */ }
  const flags = Object.keys(localStorage).filter((k) => k.startsWith('synced-')); // set by older versions, which didn't note the owner
  const someoneElse = owner ? owner.uid !== me.uid && owner.email !== me.email : flags.some((k) => k !== 'synced-' + me.uid);
  if (someoneElse && S.all('accounts').length) {
    const choice = (await onlyStarter()) ? 'use' : await askOwner(me.email, owner?.email);
    if (user !== me) return false;
    if (choice === 'cancel') { await signOutNow(); return false; }
    if (choice === 'use') { await S.clearAll(); ls.set('synced-' + me.uid, null); }
  }
  return true;
}
async function askOwner(email, other) {
  const [{ openSheet, closeSheet }, { h }] = await Promise.all([import('./ui.js'), import('./util.js')]);
  const el = document.getElementById('sheet');
  if (el.open) await new Promise((r) => el.addEventListener('close', r, { once: true })); // let an open form finish first
  return new Promise((res) => {
    let pick = 'cancel';
    openSheet(h`<div class="row between"><h2>Whose data should this device show?</h2></div>
      <p>This device already has data${other ? h` from <b>${other}</b>` : ' from a different sign-in'}. You're signing in as <b>${email}</b>.</p>
      <div class="stack"><button class="primary" data-own="use">Show only ${email}'s data</button>
      <p class="small muted" style="margin:0 0 8px">Removes the other data from this device. Whatever was already synced stays in the other account.</p>
      <button data-own="combine">Add this device's data to ${email}</button>
      <p class="small muted" style="margin:0 0 8px">Choose this if the data here is yours, for example after making a new account.</p>
      <button class="link" data-own="cancel">Cancel and sign out</button></div>`, (root) => {
      root.querySelectorAll('[data-own]').forEach((b) => b.onclick = () => { pick = b.dataset.own; closeSheet(); });
    });
    el.addEventListener('close', () => res(pick), { once: true });
  });
}

function reconnect() { connect().catch(fail); }
function fail(e) { console.error(e); live.failed = true; setStatus(e?.code === 'unavailable' && navigator.onLine === false ? 'offline' : 'error'); }
function refresh() {
  if (live.failed) return;
  const st = Object.values(live.cols);
  if (st.some((x) => x.cache)) return setStatus(navigator.onLine === false ? 'offline' : 'syncing');
  if (st.some((x) => x.pending)) return setStatus('saving');
  lastSync = new Date(); setStatus('on');
}

async function connect() {
  stop();
  const me = user, mine = run, still = () => mine === run && user === me;
  live = { failed: false, cols: Object.fromEntries(S.COLLECTIONS.map((c) => [c, { cache: true, pending: false, checked: false, stale: new Map() }])) };
  if (!(await claimDevice(me)) || !still()) return;
  setStatus('syncing');
  const flag = 'synced-' + me.uid;
  if (!ls.get(flag)) { // first time on this device; must ask the server, because the offline copy is empty and would look like a new account
    const remoteHasData = !(await fb.f.getDocsFromServer(fb.f.query(col('accounts'), fb.f.limit(1)))).empty;
    if (!still()) return;
    if (remoteHasData && await onlyStarter()) await S.clearAll(); // new device: take the cloud copy, drop the starter setup
    else if (remoteHasData) await prepareMerge();
    else if (!remoteHasData && !S.all('accounts').length) (await import('./defaults.js')).install(); // brand-new everywhere
    ls.set(flag, '1');
  }
  ls.set('dataOwner', JSON.stringify({ uid: me.uid, email: me.email }));
  S.setSyncHook((c, docs) => { if (still()) upload(c, docs).catch((e) => { if (still()) fail(e); }); });
  for (const c of S.COLLECTIONS) {
    let queue = Promise.resolve(); // one update at a time, in order
    unsubs.push(fb.f.onSnapshot(col(c), { includeMetadataChanges: true }, (snap) => {
      queue = queue.then(async () => {
        if (!still()) return;
        const docs = snap.docChanges().filter((ch) => ch.type !== 'removed').map((ch) => decode(ch.doc.data()));
        if (docs.length) await S.applyRemote(c, docs);
        const st = live.cols[c];
        // Another device's old offline edit can land on top of a newer one. If this device has the newer one, send it again.
        for (const d of docs) if (S.version(c, d.id) > (d.updatedAt || 0)) st.stale.set(d.id, d.updatedAt || 0); else st.stale.delete(d.id);
        if (!snap.metadata.fromCache && !st.checked) { st.checked = true; await uploadMissing(c, snap, still); st.stale.clear(); }
        else if (st.stale.size && !snap.metadata.fromCache && !snap.metadata.hasPendingWrites) {
          const again = (await Promise.all([...st.stale].filter(([id, v]) => S.version(c, id) > v).map(([id]) => S.rawGet(c, id)))).filter(Boolean);
          st.stale.clear(); if (again.length && still()) upload(c, again).catch((e) => { if (still()) fail(e); });
        }
        if (!still()) return;
        st.cache = snap.metadata.fromCache; st.pending = snap.metadata.hasPendingWrites; refresh();
      }).catch((e) => { if (still()) fail(e); });
    }, (e) => { if (still()) fail(e); }));
  }
}
// The cloud's full copy has arrived: send anything this device has that is newer or that the cloud never got.
async function uploadMissing(c, snap, still) {
  const there = new Map(snap.docs.map((d) => { const x = d.data(); return [String(x.id ?? d.id), x.updatedAt || 0]; }));
  const docs = (await S.rawAll(c)).filter((d) => !d._json && (!there.has(String(d.id)) ? !d.deleted : (d.updatedAt || 0) > there.get(String(d.id))));
  if (docs.length && still()) upload(c, docs).catch((e) => { if (still()) fail(e); });
}
function stop() { run++; unsubs.forEach((u) => u()); unsubs = []; S.setSyncHook(null); }
