// End-to-end checks of what the screens show, using records like a real month in the app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { removeAccount, remove, upsert } from '../src/core/actions.ts';
import { fromBackup, toBackup } from '../src/core/backup.ts';
import { toCsv } from '../src/core/csv.ts';
import { toSheets } from '../src/core/excel.ts';
import { balance, breakdown, byId, categoryLabel, categoryName, converterFor, inPeriod, lastEmoji, periodOf, runningBalances, totals } from '../src/core/ledger.ts';
import { dueReminders, isOverdue, loanConflict, loanStatus } from '../src/core/loans.ts';
import { format } from '../src/core/money.ts';
import { account, initialState } from '../src/core/seed.ts';
import type { State, Txn } from '../src/core/types.ts';

const at = (d: number, h: number, m = 0) => +new Date(2026, 11, d, h, m);
let n = 0;
const txn = (over: Partial<Txn>): Txn => ({
  id: `t${n++}`, kind: 'expense', date: at(1, 12), amount: 0, toAmount: 0, baseAmount: over.amount ?? 0, baseCurrency: 'INR',
  note: '', accountId: 'account.bank', toAccountId: null, categoryId: null, ...over,
});

/** December 2026 as in the screenshot: salary, three expenses and ₹1,000 lent to Santhosh, due on the 7th. */
function december(): State {
  const s = initialState('INR');
  s.accounts[1].opening = 200_000;
  s.accounts.push(account('santhosh', 'Santhosh', 'person', 'INR'));
  s.categories.push(
    { id: 'expense.Education.Online Course', name: 'Online Course', icon: 'book', emoji: '📔', kind: 'expense', parentId: 'expense.Education', order: 0 },
    { id: 'expense.Food.Snacks', name: 'Snacks', icon: 'restaurant', emoji: '🍟', kind: 'expense', parentId: 'expense.Food', order: 2 },
  );
  s.txns = [
    txn({ id: 'salary', kind: 'income', amount: 1_050_000, date: at(1, 9), categoryId: 'income.Salary' }),
    txn({ id: 'snacks', amount: 5_000, date: at(1, 12), categoryId: 'expense.Food.Snacks', note: 'Chicken pakkoda' }),
    txn({ id: 'washing', amount: 3_000, date: at(1, 13), categoryId: 'expense.Home.Utilities', note: '3 pairs of Washing liquid' }),
    txn({ id: 'lend', kind: 'transfer', amount: 100_000, toAmount: 100_000, date: at(1, 18), toAccountId: 'santhosh', loan: 'lend', dueDate: at(7, 0), note: 'Santhosh he promised to return 7' }),
    txn({ id: 'course', amount: 63_900, date: at(2, 10), categoryId: 'expense.Education.Online Course', note: 'C# with Dsa Course in Udemy' }),
  ];
  return s;
}

const monthTotals = (s: State) => {
  const month = periodOf('month', at(2, 12), 1, s.settings.cycleDay);
  const sum = totals(s.txns.filter(inPeriod(month)), converterFor(s), byId(s.accounts));
  return { ...sum, total: sum.income - sum.expense - sum.lent };
};

test('home: Total takes off money lent, and repayments bring it back', () => {
  const s = december();
  const sum = monthTotals(s);
  assert.deepEqual([sum.income, sum.expense, sum.lent, sum.unconverted], [1_050_000, 71_900, 100_000, 0]);
  assert.equal(format(sum.total, 'INR', 'en-IN'), '₹8,781.00');
  // Santhosh pays back part of it, then the rest.
  s.txns.push(txn({ id: 'back1', kind: 'transfer', accountId: 'santhosh', toAccountId: 'account.bank', amount: 40_000, toAmount: 40_000, date: at(5, 20), loan: 'repayment' }));
  assert.equal(monthTotals(s).total, 918_100);
  s.txns.push(txn({ id: 'back2', kind: 'transfer', accountId: 'santhosh', toAccountId: 'account.bank', amount: 60_000, toAmount: 60_000, date: at(8, 20), loan: 'repayment' }));
  assert.equal(format(monthTotals(s).total, 'INR', 'en-IN'), '₹9,781.00');
  // Income and Expense never include loans.
  assert.deepEqual([monthTotals(s).income, monthTotals(s).expense], [1_050_000, 71_900]);
});

test('transaction rows: each shows what the account held before and after', () => {
  const s = december();
  const steps = runningBalances(s);
  const bank = (id: string) => steps.get(id)!.get('account.bank');
  assert.deepEqual(bank('salary'), [200_000, 1_250_000]);
  assert.deepEqual(bank('snacks'), [1_250_000, 1_245_000]);
  assert.deepEqual(bank('washing'), [1_245_000, 1_242_000]);
  assert.deepEqual(bank('lend'), [1_242_000, 1_142_000]);
  assert.deepEqual(steps.get('lend')!.get('santhosh'), [0, 100_000]);
  assert.deepEqual(bank('course'), [1_142_000, 1_078_100]);
  assert.equal(bank('course')![1], balance(s.accounts[1], s.txns));
  // Order in the list doesn't matter, only the date and time.
  assert.deepEqual(runningBalances({ ...s, txns: [...s.txns].reverse() }).get('course')!.get('account.bank'), [1_142_000, 1_078_100]);
});

test('running balances always agree with account balances, whatever the records', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const s = initialState('SGD');
  s.accounts.push(account('card', 'Card', 'card', 'SGD', -5000), account('alex', 'Alex', 'person', 'SGD'), account('usd', 'USD', 'bank', 'USD', 900));
  const ids = s.accounts.map((a) => a.id);
  for (let i = 0; i < 400; i++) {
    const kind = (['expense', 'income', 'transfer'] as const)[Math.floor(random() * 3)];
    const from = ids[Math.floor(random() * ids.length)];
    const to = ids.filter((id) => id !== from)[Math.floor(random() * (ids.length - 1))];
    const amount = 1 + Math.floor(random() * 50_000);
    // Several share a time, to check that ties keep their order.
    s.txns.push(txn({ kind, accountId: from, toAccountId: kind === 'transfer' ? to : null, amount, toAmount: kind === 'transfer' ? Math.round(amount * (0.5 + random())) : 0, date: at(1 + Math.floor(random() * 28), Math.floor(random() * 3)) }));
  }
  const steps = runningBalances(s);
  for (const a of s.accounts) {
    const mine = s.txns.map((t, i) => ({ t, i })).filter(({ t }) => t.accountId === a.id || t.toAccountId === a.id).sort((x, y) => x.t.date - y.t.date || x.i - y.i);
    let held = a.opening;
    for (const { t } of mine) {
      const [before, after] = steps.get(t.id)!.get(a.id)!;
      assert.equal(before, held);
      held = after;
    }
    assert.equal(held, balance(a, s.txns), a.name);
  }
});

test('people: what is still owed, when it is due, and the reminder', () => {
  const s = december();
  s.txns.push(txn({ id: 'back1', kind: 'transfer', accountId: 'santhosh', toAccountId: 'account.bank', amount: 40_000, toAmount: 40_000, date: at(5, 20), loan: 'repayment' }));
  const status = loanStatus(s.accounts[2], s.txns, at(6, 12));
  assert.equal(status.balance, 60_000);
  assert.deepEqual(status.open.map((d) => [d.txnId, d.amount, d.dueDate]), [['lend', 60_000, at(7, 0)]]);
  assert.equal(isOverdue(at(7, 0), at(7, 23)), false);
  assert.equal(isOverdue(at(7, 0), at(8, 0, 1)), true);
  const [reminder] = dueReminders(s, false, at(6, 12));
  assert.equal(reminder.at, at(7, 9));
  assert.match(reminder.body, /^Santhosh should return ₹600\.00 today\.$/);
});

test('people: repayments of money you borrowed are checked the same way', () => {
  const s = december();
  s.accounts.push(account('arun', 'Arun', 'person', 'INR'));
  const borrow = txn({ id: 'borrow', kind: 'transfer', accountId: 'arun', toAccountId: 'account.bank', amount: 50_000, toAmount: 50_000, date: at(3, 9), loan: 'borrow' });
  const repaid = txn({ id: 'repaid', kind: 'transfer', accountId: 'account.bank', toAccountId: 'arun', amount: 20_000, toAmount: 20_000, date: at(4, 9), loan: 'repayment' });
  s.txns.push(borrow, repaid);
  assert.equal(loanStatus(s.accounts[3], s.txns, at(5, 9)).balance, -30_000);
  assert.match(loanConflict(s, upsert(s, 'txns', { ...borrow, amount: 10_000, toAmount: 10_000 }).txns) ?? '', /^Repayments with Arun /);
  assert.equal(loanConflict(s, upsert(s, 'txns', { ...borrow, amount: 20_000, toAmount: 20_000 }).txns), null);
  assert.match(loanConflict(s, remove(s, 'txns', 'borrow').txns) ?? '', /Arun/);
  // Santhosh's loan is untouched by any of this.
  assert.equal(loanConflict(s, remove(s, 'txns', 'lend').txns), null);
});

test('categories: emoji show on screen but not in exports', () => {
  const s = december();
  const categories = byId(s.categories);
  assert.equal(categoryLabel('expense.Education.Online Course', categories), 'Education › Online Course 📔');
  s.categories = s.categories.map((c) => (c.id === 'expense.Education' ? { ...c, emoji: '📚' } : c));
  assert.equal(categoryLabel('expense.Education.Online Course', byId(s.categories)), 'Education 📚 › Online Course 📔');
  assert.equal(categoryLabel(null, categories), 'Uncategorised');
  assert.equal(categoryLabel('gone', categories), 'Uncategorised');
  assert.equal(categoryName('expense.Education.Online Course', byId(s.categories)), 'Education › Online Course');
  const slices = breakdown(s.txns, 'expense', converterFor(s), byId(s.accounts), byId(s.categories));
  assert.deepEqual(slices.map((x) => [x.name, x.amount]), [['Education 📚', 63_900], ['Food', 5_000], ['Home', 3_000]]);
  assert.ok(!toCsv(s).includes('📔') && !toCsv(s).includes('📚'));
  assert.equal(lastEmoji('Food 🍔 and 🍟'), '🍟');
});

test('exports: transfers, loans, due dates and subcategories land in the right columns', () => {
  const s = december();
  s.accounts.push(account('myr', 'Wallet', 'cash', 'MYR'), account('ali', 'Ali', 'person', 'MYR'));
  s.txns.push(
    txn({ id: 'move', kind: 'transfer', accountId: 'account.bank', toAccountId: 'account.cash', amount: 20_000, toAmount: 20_000, date: at(3, 9) }),
    // Saved without a rate: its value is in its own currency until one is added.
    txn({ id: 'ringgit', kind: 'transfer', accountId: 'myr', toAccountId: 'ali', amount: 5_000, toAmount: 5_000, baseAmount: 5_000, baseCurrency: 'MYR', date: at(4, 9), loan: 'lend' }),
    txn({ id: 'misc', amount: 1_000, date: at(4, 10) }),
  );
  const csv = toCsv(s).trim().split('\r\n');
  assert.equal(csv.length, s.txns.length + 1);
  const row = (note: string, date: string) => csv.find((line) => line.startsWith(date) && (!note || line.includes(note)))!;
  assert.equal(row('Chicken pakkoda', '2026-12-01 12:00'), '2026-12-01 12:00,expense,"Bank","","Food › Snacks",50.00,INR,,,50.00,INR,"Chicken pakkoda"');
  assert.equal(row('', '2026-12-03 09:00'), '2026-12-03 09:00,transfer,"Bank","Cash","",200.00,INR,200.00,INR,200.00,INR,""');
  assert.equal(row('', '2026-12-04 09:00'), '2026-12-04 09:00,transfer,"Wallet","Ali","",50.00,MYR,50.00,MYR,50.00,MYR,""');

  const [sheet, months, balances] = toSheets(s, at(8, 12));
  const cells = (id: string) => sheet.rows[[...s.txns].sort((a, b) => a.date - b.date).findIndex((t) => t.id === id)];
  const lend = cells('lend');
  assert.deepEqual([lend[1], lend[2], lend[3], lend[10], lend[12], lend[13]], ['Transfer', 'Bank', 'Santhosh', null, 'Lend', { day: at(7, 0) }]);
  assert.deepEqual([cells('snacks')[4], cells('snacks')[5]], ['Food', 'Snacks']);
  assert.deepEqual([cells('misc')[4], cells('misc')[5], cells('misc')[10]], ['', '', { value: 10, decimals: 2 }]);
  assert.equal(months.rows.length, 1);
  assert.deepEqual(months.rows[0].slice(2, 5), [{ value: 10_500, decimals: 2 }, { value: 729, decimals: 2 }, { value: 9_771, decimals: 2 }]);
  // The ringgit loan can't be valued without a rate, so it isn't in the summary's figures.
  assert.equal(months.rows[0][5], '');
  assert.deepEqual(balances.rows.find((r) => r[0] === 'Santhosh')!.slice(3, 4), [{ value: 1_000, decimals: 2 }]);
  assert.equal(balances.rows.find((r) => r[0] === 'Wallet')![4], null);
});

test('backups keep every field: loans, due dates, emoji and values without a rate', () => {
  const s = december();
  s.txns.push(txn({ id: 'ringgit', kind: 'transfer', accountId: 'account.bank', toAccountId: 'santhosh', amount: 5_000, toAmount: 5_000, baseAmount: 5_000, baseCurrency: 'MYR', date: at(4, 9), loan: 'lend' }));
  s.budgets.push({ id: 'b', amount: 500_000, currency: 'INR', categoryId: 'expense.Food' });
  s.settings = { ...s.settings, cycleDay: 25, autoRates: false, categorySet: 2 };
  assert.deepEqual(fromBackup(toBackup(s)), { ...s, settings: { ...s.settings, ratesUpdated: 0, lastBackup: 0 } });
});

test('accounts: an unused account can be deleted, a used one only archived', () => {
  const s = december();
  s.accounts.push(account('spare', 'Spare', 'savings', 'INR'));
  assert.deepEqual(removeAccount(s, 'spare').accounts.map((a) => a.id), ['account.cash', 'account.bank', 'santhosh']);
  assert.equal(removeAccount(s, 'santhosh'), s);
  assert.equal(removeAccount(s, 'account.bank'), s);
});
