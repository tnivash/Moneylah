import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeRecords, recordsOf, sameRecords, type Records } from '../src/core/sync.ts';
import { initialState } from '../src/core/seed.ts';
import { addBillCategories } from '../src/core/billCategories.ts';

const acc = (id: string, name = id) => ({ id, name, kind: 'bank', currency: 'SGD', opening: 0, includeInTotal: true, archived: false, statementDay: 0, paymentDay: 0, creditLimit: 0 }) as Records['accounts'][number];
const txn = (id: string, accountId: string, amount = 100) => ({ id, kind: 'expense', date: 1, amount, toAmount: 0, baseAmount: amount, baseCurrency: 'SGD', note: '', accountId, toAccountId: null, categoryId: null }) as Records['txns'][number];
const recs = (accounts: Records['accounts'], txns: Records['txns'] = []): Records => ({ accounts, categories: [], txns, budgets: [] });

test('records added on both phones are joined', () => {
  const base = recs([acc('a')]);
  const m = mergeRecords(base, recs([acc('a')], [txn('t1', 'a')]), recs([acc('a')], [txn('t2', 'a')]));
  assert.deepEqual(m.txns.map((t) => t.id).sort(), ['t1', 't2']);
});

test('a deletion on one phone is kept, an edit on the other wins over it', () => {
  const base = recs([acc('a')], [txn('t1', 'a'), txn('t2', 'a')]);
  const deleted = mergeRecords(base, base, recs([acc('a')], [txn('t2', 'a')]));
  assert.deepEqual(deleted.txns.map((t) => t.id), ['t2']);
  const edited = mergeRecords(base, recs([acc('a')], [txn('t1', 'a', 999), txn('t2', 'a')]), recs([acc('a')], [txn('t2', 'a')]));
  assert.equal(edited.txns.length, 2);
});

test('only the other phone changed a record: its version is taken', () => {
  const base = recs([acc('a')], [txn('t1', 'a')]);
  const m = mergeRecords(base, base, recs([acc('a')], [txn('t1', 'a', 500)]));
  assert.equal(m.txns[0].amount, 500);
});

test('a device joining keeps its own new records, and the shared copy wins a clash', () => {
  const m = mergeRecords(null, recs([acc('a', 'mine'), acc('c')]), recs([acc('a', 'theirs'), acc('b')]));
  assert.deepEqual(m.accounts.map((a) => a.id).sort(), ['a', 'b', 'c']);
  assert.equal(m.accounts.find((a) => a.id === 'a')!.name, 'theirs');
});

test('a fresh install never replaces the Cash and Bank accounts in use, or brings back deleted built-ins', () => {
  const fresh = initialState('USD');
  const inUse = initialState('SGD');
  inUse.accounts = [{ ...inUse.accounts[0], opening: 5_000 }, { ...inUse.accounts[1], name: 'DBS' }];
  // Deleted on the phone in use: a category, and a whole group with its subcategories.
  inUse.categories = inUse.categories.filter((c) => c.id !== 'expense.Travel' && !c.id.startsWith('expense.Home'));
  const m = mergeRecords(null, recordsOf(fresh), recordsOf(inUse));
  assert.deepEqual(m.accounts.map((a) => [a.id, a.name, a.currency, a.opening]), [['account.cash', 'Cash', 'SGD', 5_000], ['account.bank', 'DBS', 'SGD', 0]]);
  assert.ok(!m.categories.some((c) => c.id === 'expense.Travel' || c.id.startsWith('expense.Home')));
  // A built-in the joining device has transactions in is kept, with its parent.
  const used = recordsOf(fresh);
  used.txns = [{ ...txn('t', 'account.cash'), categoryId: 'expense.Home.Rent' }];
  const kept = mergeRecords(null, used, recordsOf(inUse));
  assert.ok(kept.categories.some((c) => c.id === 'expense.Home.Rent') && kept.categories.some((c) => c.id === 'expense.Home'));
  assert.equal(kept.txns.length, 1);
});

test('values worked out from live prices are not edits', () => {
  const priced = (value: number, held: number) => ({ ...acc('a'), value, valueAt: value, link: { source: 'yahoo', code: 'X', name: 'X', units: 1, unitsAt: 1, held, price: value } }) as Records['accounts'][number];
  assert.ok(sameRecords(recs([priced(1, 1)]), recs([priced(2, 3)])));
  // Without a live price, a value is typed in, so it is an edit.
  const typed = (value: number) => ({ ...acc('a'), value, valueAt: 1 }) as Records['accounts'][number];
  assert.ok(!sameRecords(recs([typed(1)]), recs([typed(2)])));
  // Changing the units held is an edit.
  assert.ok(!sameRecords(recs([priced(1, 1)]), recs([{ ...priced(1, 1), link: { ...priced(1, 1).link!, units: 2 } }])));
});

test('a transaction on an account deleted elsewhere is dropped', () => {
  const base = recs([acc('a'), acc('b')]);
  const m = mergeRecords(base, recs([acc('a'), acc('b')], [txn('t1', 'b')]), recs([acc('a')]));
  assert.equal(m.txns.length, 0);
});

test('fetched prices are not edits', () => {
  const linked = (price: number) => ({ ...acc('a'), link: { source: 'yahoo', code: 'X', name: 'X', units: 1, unitsAt: 1, price } }) as Records['accounts'][number];
  assert.ok(sameRecords(recs([linked(1)]), recs([linked(2)])));
});

test('whichever phone reaches Google first, the accounts in use survive and deleted built-ins stay deleted', () => {
  const fresh = recordsOf(initialState('USD'));
  const inUse = recordsOf(initialState('SGD'));
  inUse.accounts = [{ ...inUse.accounts[0], opening: 5_000 }, { ...inUse.accounts[1], name: 'DBS' }];
  inUse.categories = inUse.categories.filter((c) => c.id !== 'expense.Travel');
  inUse.txns = [txn('t1', 'account.bank')];
  const expectAccounts = [['account.cash', 'Cash', 'SGD', 5_000], ['account.bank', 'DBS', 'SGD', 0]];
  const view = (m: Records) => m.accounts.map((a) => [a.id, a.name, a.currency, a.opening]);

  // The fresh phone joins a shared copy made by the phone in use.
  const joined = mergeRecords(null, fresh, inUse);
  assert.deepEqual(view(joined), expectAccounts);
  assert.ok(!joined.categories.some((c) => c.id === 'expense.Travel'));
  // The fresh phone got there first: the phone in use joins its blank copy.
  const first = mergeRecords(null, inUse, fresh);
  assert.deepEqual(view(first), expectAccounts);
  assert.ok(!first.categories.some((c) => c.id === 'expense.Travel'));
  assert.equal(first.txns.length, 1);
  // Neither changed Cash, but the phone in use has transactions in it: its currency is kept, whichever way round.
  const unchanged = recordsOf(initialState('SGD'));
  unchanged.txns = [txn('t2', 'account.cash')];
  for (const m of [mergeRecords(null, unchanged, fresh), mergeRecords(null, fresh, unchanged)]) {
    assert.equal(m.accounts.find((a) => a.id === 'account.cash')!.currency, 'SGD');
  }
  // Two untouched installs: nothing is lost, and the category list isn't doubled.
  const both = mergeRecords(null, fresh, recordsOf(initialState('USD')));
  assert.equal(both.categories.length, fresh.categories.length);
});

test('categories only some devices add, such as the bill categories, are kept when the other device lacks them', () => {
  const withBills = recordsOf(addBillCategories(initialState('SGD')));
  const without = recordsOf(initialState('SGD'));
  for (const m of [mergeRecords(null, without, withBills), mergeRecords(null, withBills, without)]) {
    assert.ok(m.categories.some((c) => c.id === 'expense.Bills'), 'Bills kept');
    assert.ok(m.categories.some((c) => c.id === 'expense.Installments.GrabPayLater'), 'GrabPayLater kept');
  }
});
