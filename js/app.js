// App entry: opens the local database, draws navigation, routes between screens.
import * as S from './store.js';
import { h } from './util.js';
import { icon, decorateTaps } from './ui.js';
import { inboxCount } from './calc.js';
import { openQuickAdd } from './views/quickadd.js';
import { applyTheme } from './views/more.js';
import { gate as lockGate } from './lock.js';
import './gestures.js';
import { showHelp, helpKey } from './views/guide.js';

const MODULES = ['home', 'budget', 'invest', 'goals', 'more', 'inbox', 'import', 'plan', 'guide'];
const VIEWS = {};
const TABS = [['home', 'Home'], ['budget', 'Budget'], ['invest', 'Invest'], ['goals', 'Goals'], ['more', 'More']];
const TAB_FOR = { trades: 'invest', inbox: 'home', import: 'more', networth: 'more', car: 'more', settings: 'more', shared: 'budget', txns: 'budget', paystubs: 'more', review: 'home', glance: 'home', plan: 'more', health: 'more', subscriptions: 'budget', trends: 'budget', cashflow: 'budget', guide: 'more' };

// Screens that aren't one of the main tabs get a Back button (the installed app has no browser back button).
const PARENT = { txns: 'budget', shared: 'budget', car: 'more', settings: 'more', networth: 'more', paystubs: 'more', import: 'more', inbox: 'home', trades: 'invest', review: 'home', glance: 'home', plan: 'more', health: 'more', subscriptions: 'budget', trends: 'budget', cashflow: 'budget', guide: 'more' };
const LABEL = Object.fromEntries(TABS);
function parentOf(name, args) {
  if (PARENT[name]) return PARENT[name];
  if ((name === 'invest' || name === 'goals' || name === 'home' || name === 'more') && args.length) return name; // e.g. #invest/exposure
  return null; // budget/<month> is still the Budget tab
}
const trail = []; // in-app history, so Back returns to exactly where you were (same month, same scroll)
const NAMES = { txns: 'Transactions', shared: 'Shared costs', car: 'Car log', settings: 'Settings', networth: 'Net worth', paystubs: 'Paystubs', import: 'Import', inbox: 'Inbox', trades: 'Buys & sells', review: 'Review', glance: 'Glance', plan: 'Plan', health: 'Data health', subscriptions: 'Subscriptions', trends: 'Trends', cashflow: 'Cash flow', guide: 'Guide' };
const SUBNAMES = { exposure: 'Overlap', performance: 'Performance', dividends: 'Dividends', allocation: 'Allocation', taxes: 'Taxes' };
const nameOf = (hash) => { const [n, ...a] = (hash || '#home').slice(1).split('/'); return n === 'invest' && SUBNAMES[a[0]] ? SUBNAMES[a[0]] : LABEL[n] || NAMES[n] || 'Back'; };
// Back returns to the screen you came from (same month, same scroll); on a fresh launch it goes to the parent tab.
function backTarget() { const prev = trail.at(-2); return prev && prev !== location.hash ? { prev, label: nameOf(prev) } : null; }
function goBack() {
  const { name, args } = route(), parent = parentOf(name, args); if (!parent) return;
  if (backTarget()) history.back(); else location.hash = '#' + parent;
}

function route() { const [name, ...args] = (location.hash.slice(1) || 'home').split('/'); return { name: VIEWS[name] ? name : 'home', args: args.map(decodeURIComponent) }; }

function drawNav(active) {
  const n = inboxCount(), on = TAB_FOR[active] || active;
  document.getElementById('nav').innerHTML = h`<div class="brand">Finance Hub</div>
    ${TABS.map(([k, label]) => h`<a href="#${k}" class="${on === k ? 'on' : ''}">${icon(k)}<span>${label}</span>${k === 'home' && n ? h`<span class="badge">${n}</span>` : ''}</a>`)}
    <a href="#inbox" class="desk ${active === 'inbox' ? 'on' : ''}">${icon('inbox')}<span>Inbox</span>${n ? h`<span class="badge">${n}</span>` : ''}</a>
    <a href="#import" class="desk ${active === 'import' ? 'on' : ''}">${icon('import')}<span>Import</span></a>`.__raw;
}

let lastKey = '', wentBack = false; const scrolls = {};
// Privacy mode blurs every amount (handy in public). Remembered on this device.
const EYE = ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'], EYE_OFF = ['M3 3l18 18', 'M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6', 'M9.9 9.9a3 3 0 0 0 4.2 4.2'];
const isPrivate = () => { try { return localStorage.getItem('privacy') === '1'; } catch { return false; } };
const applyPrivacy = () => document.documentElement.classList.toggle('private', isPrivate());
const HELP_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M9.4 9.2a2.7 2.7 0 0 1 5.2 1c0 1.8-2.6 2.3-2.6 4"/><path d="M12 17.6h.01"/></svg>';
const privacyBtn = (hideHelp) => `<div class="top-actions">${hideHelp ? '' : `<button type="button" class="icon-btn" id="help-btn" aria-label="Help for this screen" title="Help for this screen">${HELP_ICON}</button>`}<button type="button" class="icon-btn" id="privacy-btn" aria-pressed="${isPrivate()}" aria-label="${isPrivate() ? 'Show amounts' : 'Hide amounts'}" title="${isPrivate() ? 'Show amounts' : 'Hide amounts'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(isPrivate() ? EYE_OFF : EYE).map((d) => `<path d="${d}"/>`).join('')}</svg></button></div>`;
function render() {
  if (document.getElementById('sheet').open) return; // don't redraw under an open form
  const { name, args } = route(), v = VIEWS[name], main = document.getElementById('main');
  if (lastKey && location.hash !== lastKey) scrolls[lastKey] = window.scrollY;
  const y = location.hash === lastKey ? window.scrollY : wentBack ? scrolls[location.hash] || 0 : 0; wentBack = false;
  drawNav(name);
  const parent = parentOf(name, args);
  main.innerHTML = privacyBtn(name === 'guide') + (parent ? `<button type="button" class="back-btn" id="back-btn"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>${backTarget()?.label || LABEL[parent] || 'Back'}</button>` : '') + v.render(...args).__raw;
  main.querySelector('#back-btn')?.addEventListener('click', goBack);
  main.querySelector('#help-btn')?.addEventListener('click', () => showHelp(helpKey(name, args)));
  main.querySelector('#privacy-btn').onclick = () => { try { localStorage.setItem('privacy', isPrivate() ? '0' : '1'); } catch { /* private browsing */ } applyPrivacy(); render(); };
  v.mount?.(main, ...args);
  decorateTaps(main);
  // On phones the tab row scrolls sideways: bring the current tab into view.
  main.querySelectorAll('.tabs').forEach((t) => { const on = t.querySelector('.on'); if (on && t.scrollWidth > t.clientWidth) t.scrollLeft = on.offsetLeft - (t.clientWidth - on.offsetWidth) / 2; });
  if (location.hash !== lastKey) main.focus({ preventScroll: true });
  window.scrollTo(0, y); lastKey = location.hash;
}

async function start() {
  applyTheme(); applyPrivacy();
  await lockGate();
  await S.open();
  for (const m of MODULES) Object.assign(VIEWS, (await import(`./views/${m}.js`)).views);
  const sync = await import('./sync.js');
  // A device with no data that has never synced: ask whether to start fresh or sign in (never runs where data exists).
  if (!S.all('accounts').length && !Object.keys(localStorage).some((k) => k.startsWith('synced-'))) await (await import('./views/welcome.js')).welcome(sync);
  // Automatic daily backup in the cloud, checked whenever sync settles, on return to the app, and hourly while it stays open.
  const { daily } = await import('./cloudbackup.js'), { drawSyncLines } = await import('./views/more.js');
  const backUp = () => daily().then(drawSyncLines);
  const look = () => { const s = sync.syncState(); return [s.email, s.status === 'signed-out', s.status === 'error', s.status === 'stuck'].join(); };
  let shown = look();
  sync.onStatus(() => { // redraw only when what's on screen really changes, so typing isn't interrupted; otherwise just update the status line
    const now = look(), { name } = route();
    if (now !== shown && (name === 'settings' || name === 'home')) render(); else drawSyncLines();
    shown = now; backUp();
  });
  setInterval(backUp, 3600e3); document.addEventListener('visibilitychange', () => { if (!document.hidden) backUp(); });
  sync.start().catch((e) => console.error(e));
  // On a category's page (#txns/<month>/<category>), + starts the expense in that category.
  document.getElementById('fab').onclick = () => { const { name, args } = route(); openQuickAdd(undefined, name === 'txns' && args[1] ? { catId: args[1] } : {}); };
  trail.push(location.hash || '#home');
  window.addEventListener('hashchange', () => { if (trail.at(-1) === location.hash) { /* same screen redrawn */ } else if (trail.at(-2) === location.hash) { trail.pop(); wentBack = true; } else trail.push(location.hash); render(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.getElementById('sheet').open && !/input|textarea|select/i.test(e.target.tagName)) goBack(); });
  document.getElementById('sheet').addEventListener('close', render);
  let t; S.onChange(() => { clearTimeout(t); t = setTimeout(render, 30); });
  render();
  if (localStorage.getItem('welcome-tip')) { localStorage.removeItem('welcome-tip'); (await import('./ui.js')).toast('All set. Set your budgets under Budget; to use this on another device, create a sync account in More → Settings.', { ms: 9000 }); }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
start().catch((e) => { document.getElementById('main').innerHTML = `<div class="card"><h2>Something went wrong</h2><p class="muted"></p></div>`; document.querySelector('#main .muted').textContent = String(e.stack || e); console.error(e); });
