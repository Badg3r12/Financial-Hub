// Starting setup for a brand-new person: a generic set of accounts, categories and one goal, all with $0 budgets.
// The welcome screen (views/welcome.js) picks which accounts to create. Everything is editable in Settings afterwards.
import * as S from './store.js';
import { uid, thisMonth } from './util.js';

// [key, name, type, extra]. The welcome screen shows these as checkboxes; `on` ones start ticked.
export const ACCOUNT_CHOICES = [
  { key: 'checking', name: 'Checking', type: 'checking', on: true },
  { key: 'savings', name: 'Savings', type: 'savings', on: true },
  { key: 'card', name: 'Credit card', type: 'credit card', on: true, isLiability: true },
  { key: 'cash', name: 'Cash', type: 'cash', on: true },
  { key: 'roth', name: 'Roth IRA', type: 'Roth IRA', isInvestment: true },
  { key: 'k401', name: '401(k)', type: 'Roth 401k', isInvestment: true },
  { key: 'brokerage', name: 'Brokerage', type: 'brokerage', isInvestment: true },
  { key: 'venmo', name: 'Venmo', type: 'Venmo' },
];

// [name, group]
export const CATEGORIES = [
  ['Rent/Mortgage', 'Essentials'], ['Utilities', 'Essentials'], ['Groceries', 'Essentials'], ['Phone', 'Essentials'],
  ['Healthcare', 'Essentials'], ['Personal Care', 'Essentials'], ['Household Supplies', 'Essentials'], ['Clothes', 'Essentials'],
  ['Gas', 'Car'], ['Car Insurance', 'Car'], ['Car Maintenance', 'Car'],
  ['Eating Out', 'Lifestyle'], ['Entertainment', 'Lifestyle'], ['Subscriptions', 'Lifestyle'], ['Travel', 'Lifestyle'],
  ['Gifts', 'Giving'], ['Charity', 'Giving'],
];

// Still exactly as install() made it? Untouched starter records can be replaced when someone signs in to an existing account.
export function isStarter(c, d) {
  if (c === 'accounts') return !d.institution && !d.closed && ACCOUNT_CHOICES.some((a) => a.name === d.name && a.type === d.type);
  if (c === 'categories') return !d.archived && ((d.name === 'Taxes' && d.group === 'Taxes') || CATEGORIES.some(([n, g]) => n === d.name && g === d.group));
  if (c === 'funds') return d.name === 'Emergency Fund' && !d.target && !d.targetDate;
  return false;
}

export function install(keys = ACCOUNT_CHOICES.filter((a) => a.on).map((a) => a.key)) {
  const accounts = ACCOUNT_CHOICES.filter((a) => keys.includes(a.key))
    .map(({ name, type, isInvestment = false, isLiability = false }) => ({ id: uid(), name, type, institution: '', isInvestment, isLiability }));
  if (!accounts.length) accounts.push({ id: uid(), name: 'Checking', type: 'checking', institution: '', isInvestment: false, isLiability: false });
  const cats = CATEGORIES.map(([name, group]) => ({ id: uid(), name, group, countsAsSpending: true, archived: false }));
  cats.push({ id: uid(), name: 'Taxes', group: 'Taxes', countsAsSpending: false, archived: false });
  const savings = accounts.find((a) => a.type === 'savings');
  const funds = [{ id: uid(), name: 'Emergency Fund', target: null, targetDate: null, acctId: savings?.id || null }];
  const spend = accounts.find((a) => a.type === 'checking') || accounts[0];
  S.putMany('accounts', accounts, { silent: true });
  S.putMany('categories', cats, { silent: true });
  S.putMany('funds', funds, { silent: true });
  S.putMany('settings', [
    { id: 'paycheck', value: { net: 0, k401: 0, splits: [], funds: [] } },
    { id: 'prefs', value: { defaultAccount: spend.id, oilInterval: 5000 } },
    { id: 'baseline', value: { month: thisMonth() } },
  ]);
}
