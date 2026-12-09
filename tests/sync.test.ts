import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeRecords, sameRecords, type Records } from '../src/core/sync.ts';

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

test('without a base nothing is lost, and this phone wins a clash', () => {
  const m = mergeRecords(null, recs([acc('a', 'mine')]), recs([acc('a', 'theirs'), acc('b')]));
  assert.equal(m.accounts.length, 2);
  assert.equal(m.accounts.find((a) => a.id === 'a')!.name, 'mine');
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
