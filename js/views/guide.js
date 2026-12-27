// How-to guide: a full Guide page (#guide) and the "?" button on every screen, which explains that screen.
// To change what a screen's help says, edit its entry in HELP below.
import { h } from '../util.js';
import { openSheet } from '../ui.js';

// Each entry: [title, one-line summary, [tips…]]. Tips may contain <b> for emphasis (they are trusted text written here).
export const HELP = {
  home: ['Home', 'Your day-to-day summary.', [
    'Cards show <b>budget left</b> this month, <b>net worth</b>, the <b>portfolio</b> and your <b>goals</b>. Tap a card to open that area.',
    'Coloured notes at the top warn when a category is <b>near or over budget</b>. Tap one to see its transactions.',
    'Tap <b>+</b> (bottom right) on any screen to log an expense: type something like <i>gas 42</i> or <i>dates 36.45 chilis</i>, or use the keypad and pick a category.',
    'If imported rows are waiting, an <b>Inbox</b> banner appears. Confirm them so they count.',
    'If you’re not signed in, a note says your data is <b>not backed up</b>. Signed in, everything saves by itself.']],
  budget: ['Budget · Month', 'Spending against your budget for one month.', [
    'Use the <b>‹ ›</b> arrows or the month menu to move between months.',
    'Each bar is a category: green is fine, yellow is close (85%+), red is over. Tap a category to see its transactions.',
    '<b>Outside the budget</b> counts one-off, shared and reimbursed work expenses, which never use up your budget.',
    'Tap <b>+ Add a category</b> at the bottom of the list to make a new category and set its monthly budget.',
    'Months before you started budgeting in the app are history and shown for reference only.']],
  'budget/year': ['Budget · Year grid', 'Every category, month by month, for a whole year.', [
    'Each card (or row on a computer) shows the year’s total against the yearly budget, with a bar for how much is used.',
    'The 12 small boxes are January to December. Darker means a bigger month. A <b>red line</b> under a month means it went over that month’s budget, shown only for categories running over for the year.',
    'Tap a month box to see that month’s transactions. Tap <b>Edit budget</b> (or the ✎ amount) to change a category’s monthly budget for the year.',
    'Tap <b>+ Add a category</b> to make a new one with its budget.']],
  'budget/since': ['Budget · Since start', 'Your real average month since you started budgeting here.', [
    'Compares your average spending per category since your start month with your budget.',
    '<b>Use suggested as the budget</b> sets each category’s budget to your average. You can undo it right after, and still change any single category from the Year grid.']],
  txns: ['Transactions', 'Every expense, newest first.', [
    'Search by merchant, note, category or amount. Use <b>Min $ / Max $</b> and the account menu to narrow it down.',
    'Tap a transaction to edit it, delete it, or <b>Split…</b> it across categories (for example one store trip that was part groceries, part household).',
    'From a category’s page, <b>Edit budget</b> changes that category’s monthly budget.']],
  trends: ['Spending trends', 'How each category changes over the last 12 months.', [
    'The chart shows total budget spending by month, with the year before for comparison once there’s data.',
    'Below, each category has a strip of 12 months. Darker = a bigger month for that category; 1.2k means $1,200. Tap a month to see what you bought.']],
  subscriptions: ['Subscriptions & bills', 'Charges that repeat on a schedule.', [
    'Found automatically when the same merchant (or the same note) shows up 3 times at a steady interval with a similar amount.',
    'Shows each one’s yearly cost, flags <b>price increases</b> and <b>new</b> subscriptions, and lists ones that have stopped.']],
  cashflow: ['Cash flow', 'Paydays and bills coming up in the next 45 days.', [
    'Paydays come from your paycheck rhythm; bills come from repeating charges.',
    'Starting from your latest checking balance snapshot, it estimates the balance after each one and shows the <b>lowest point</b>. Everyday spending isn’t included, so keep a cushion.',
    'Keep checking accurate by adding a snapshot under <b>Net worth</b>.']],
  invest: ['Invest · Holdings', 'Everything you own in the brokerage and Roth IRA, plus the 401(k).', [
    'Prices update automatically each weekday evening. <b>Override a price</b> lets you type one in (it’s replaced at the next update).',
    'Tap a holding for its chart (1M to All), returns, 52-week range, gain, and every trade.',
    '<b>Add trade</b> records a buy, sell or dividend reinvestment. Vanguard files imported under Import add these for you.',
    'Swipe the tab row for Performance, Dividends, Allocation, Taxes, and Overlap & exposure.']],
  trades: ['All buys & sells', 'Every trade, grouped by month.', [
    'Filter by account or by type (buys, sells, dividend reinvestments). Tap ✕ to delete a trade; you can undo right after.']],
  'invest/performance': ['Performance', 'Are your picks beating a simple index fund?', [
    'Compares your brokerage + Roth IRA with putting the same money into one fund (VTI by default) on the same days.',
    'Pick a different comparison (VOO, VT, QQQ, SCHD) from the menu and a time range with the buttons. Tap or hover the chart to read values.']],
  'invest/dividends': ['Dividends', 'Dividends you’ve reinvested.', [
    'Last 12 months, an estimate for the next 12, and the history by month.',
    '<b>Yield on cost</b> is the last year’s dividends compared with what you paid.']],
  'invest/allocation': ['Allocation', 'Your mix of investments against your targets.', [
    'Tap <b>Set targets</b> to choose percentages (they must add up to 100%). The black tick on each bar is the target.',
    '<b>Where to put your next deposit</b> splits new money toward what’s furthest below target, so you rebalance without selling.',
    'Sectors and US vs. international look inside your funds at the companies they hold.']],
  'invest/taxes': ['Taxes', 'Gains and losses in your taxable brokerage account.', [
    'Roth accounts are tax-free, so only the brokerage is shown.',
    'Lots held over a year are <b>long-term</b> (taxed less). The list shows when short-term lots turn long-term.',
    '<b>Losses you could harvest</b> flags lots below cost, with a warning when a recent buy would make it a wash sale. This is information, not tax advice.']],
  'invest/exposure': ['Overlap & exposure', 'What you really own, company by company.', [
    'The overlap table shows how much your funds hold the same companies. High overlap means they move together.',
    'The company list adds your direct shares and your share of every fund’s holdings, ranked by dollars.']],
  goals: ['Goals', 'Savings goals, and which savings account holds each.', [
    'Each card shows progress, whether you’re on track for the target date, what it needs per month, and what you’ve actually been putting in.',
    'Tap a goal to edit it or add or take out money. <b>Apply paycheck</b> adds each goal’s amount from your paycheck template in one go.',
    '<b>Match bank balances</b> lets you type what the bank shows; the difference is recorded as an adjustment.']],
  more: ['More', 'Everything else lives here.', [
    'Net worth, Paystubs & 401(k), Inbox, Import, Settings, and the insight screens (Monthly review, Plan, Cash flow, Subscriptions, Trends, Data health, At a glance).',
    'Open the <b>Guide</b> for a full walkthrough of the app.']],
  settings: ['Settings', 'Sync, backups, security and your lists.', [
    '<b>Sync</b> connects this device to your Firebase account so every device has the same data.',
    '<b>Backups are automatic</b> once you’re signed in: a dated copy is kept every day you use the app (the last 30), plus one before you import files (at most every 10 minutes, while sync is connected). <b>Restore a past version</b> goes back to any of them, and can be undone.',
    '<b>Save a copy…</b> is optional: a file for iCloud Drive, Google Drive, OneDrive or this device.',
    '<b>Face ID lock</b> asks for Face ID when the app opens. <b>Accent color</b> and <b>Theme</b> change the look.',
    'Categories, Accounts and Merchant rules can all be edited here.']],
  networth: ['Net worth', 'Everything you own minus what you owe.', [
    'Investments use current prices. Other accounts use the latest balance snapshot you’ve entered.',
    'Tap <b>Add snapshot</b> each month and type in balances from your bank apps.',
    'An <b>unexplained</b> difference means holdings and the account balance don’t match (missing trades, cash, or an old snapshot).']],
  paystubs: ['Paystubs & 401(k)', 'Income, taxes, and the Roth 401(k).', [
    'Add paystub PDFs or screenshots, or type one in. The app checks the math before saving.',
    'Each quarter, add your 401(k) statement the same way; it updates the 401(k) value.']],
  inbox: ['Inbox', 'Imported rows waiting for you to confirm.', [
    'Pick a category (or mark it as a transfer, income, work expense or ignore) and confirm. Matches with your Quick add entries merge automatically.',
    'Each choice teaches the app that merchant, so next time it’s filled in for you.']],
  import: ['Import', 'Bring in statements and files.', [
    'Bank and card statements (PDF, CSV or OFX), Vanguard transaction files, paystubs, 401(k) statements, and the old spreadsheets.',
    'Account numbers are never read or stored.']],
  review: ['Monthly review', 'How a month went, on one page.', [
    'Money in, spent, saved and your savings rate; investments split into money you added vs. market change; net-worth change; over-budget categories; and the biggest purchases.',
    'Use <b>‹ ›</b> to look at other months.']],
  plan: ['Plan', 'Where your savings are taking you.', [
    'Savings rate, a net-worth projection and milestones. Drag <b>Extra a month</b> to see what saving more would do.',
    'Tap <b>Assumptions</b> to enter your birth year, retirement age and expected return.',
    'Roth IRA shows contributions against this year’s limit; tap <b>Set amount</b> to enter the real figure. The 401(k) projection uses your paystubs.']],
  health: ['Data health', 'Things to tidy up so the numbers stay right.', [
    'Lists missing or stale prices, balances that don’t match holdings, old snapshots, uncategorized rows and backup status. Tap one to go fix it.',
    '<b>Suggested merchant rules</b>: add one to fill in that category automatically on future imports.']],
  glance: ['At a glance', 'Just the big numbers.', [
    'Net worth, today’s investment change, budget left and the next bill. Handy as a quick check.']],
  car: ['Car log', 'Service history and the next oil change.', ['Tap <b>Add service</b> after each visit. The oil-change interval is set in Settings.']],
  shared: ['Shared costs', 'Costs you track but didn’t pay yourself.', ['Kept for the record; never counted in your personal spending.']],
  guide: ['Guide', 'How to use Finance Hub.', ['Tap any section below, or use the <b>?</b> button at the top of each screen for help with that screen.']],
};

// Which help entry fits the current route.
export function helpKey(name, args = []) {
  if (name === 'invest' && args[0] && HELP['invest/' + args[0]]) return 'invest/' + args[0];
  if (name === 'budget' && (args[1] === 'year' || args[1] === 'since')) return 'budget/' + args[1];
  return HELP[name] ? name : 'home';
}

const tipList = (tips) => h`<ul class="help-tips">${tips.map((t) => h`<li>${{ __raw: t }}</li>`)}</ul>`;

export function showHelp(key) {
  const [title, summary, tips] = HELP[key] || HELP.home;
  openSheet(h`<div class="row between"><h2>${title}</h2><button class="link" data-close>Close</button></div>
    <p class="muted" style="margin-top:0">${summary}</p>${tipList(tips)}
    <div class="row between" style="margin-top:14px"><a class="btn" href="#guide" data-close>Open the full guide</a><button class="primary" data-close>Got it</button></div>`);
}

// ---- The Guide page ----
const SECTIONS = [
  ['Getting started', ['home', 'budget', 'txns']],
  ['Budget tools', ['budget/year', 'budget/since', 'trends', 'subscriptions', 'cashflow']],
  ['Investing', ['invest', 'trades', 'invest/performance', 'invest/dividends', 'invest/allocation', 'invest/taxes', 'invest/exposure', 'paystubs']],
  ['Goals and net worth', ['goals', 'networth', 'review', 'plan']],
  ['Bringing data in', ['import', 'inbox']],
  ['Keeping things right', ['health', 'settings', 'glance', 'car']],
];
const HREF = { 'budget/year': '#budget/' + new Date().toLocaleDateString('en-CA').slice(0, 7) + '/year', 'budget/since': '#budget/' + new Date().toLocaleDateString('en-CA').slice(0, 7) + '/since' };
function render() {
  return h`<h1>Guide</h1>
  <div class="card" style="margin-bottom:14px"><h2>The basics in one minute</h2><ol class="help-tips">
    <li><b>Log spending</b> with the <b>+</b> button on any screen, or import bank statements under <b>Import</b> and confirm them in the <b>Inbox</b>.</li>
    <li><b>Check the Budget tab</b> to see each category against its monthly budget. Add categories and set budgets right there.</li>
    <li><b>Investments update themselves</b>: prices refresh every weekday evening. Import Vanguard files to record trades.</li>
    <li><b>Once a month</b>: add balance snapshots under Net worth, and look at the Monthly review.</li>
    <li>Tap <b>?</b> at the top of any screen for help with that screen, or <b>the eye</b> to hide all amounts.</li></ol></div>
  ${SECTIONS.map(([sec, keys]) => h`<h3 class="help-sec">${sec}</h3><div class="card" style="padding:4px 16px;margin-bottom:14px">${keys.map((k) => { const [title, summary, tips] = HELP[k];
    return h`<details class="help-item"><summary><span><b>${title}</b><span class="small muted">${summary}</span></span></summary>${tipList(tips)}<a class="small" href="${HREF[k] || '#' + k}">Go to ${title} ›</a></details>`; })}</div>`)}
  <p class="small muted">Your data stays on your devices and your own Firebase project. Account numbers are never stored.</p>`;
}
export const views = { guide: { render } };
