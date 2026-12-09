import { test } from 'node:test';
import assert from 'node:assert/strict';
import { remove } from '../src/core/actions.ts';
import { fromBackup, toBackup } from '../src/core/backup.ts';
import { investments } from '../src/core/investments.ts';
import { balance, byId, converterFor, totals } from '../src/core/ledger.ts';
import { nextSip, ordinal, runSips, sipDue, sipSource } from '../src/core/sip.ts';
import { account, initialState } from '../src/core/seed.ts';
import type { Account, Sip, State } from '../src/core/types.ts';

const at = (y: number, m: number, d: number, h = 9) => +new Date(y, m - 1, d, h);
const midnight = (y: number, m: number, d: number) => +new Date(y, m - 1, d);
const plan = (over: Partial<Sip> = {}): Sip => ({ amount: 500_000, day: 5, from: 'inr.bank', since: midnight(2026, 1, 1), through: 0, ...over });

/** An Indian bank and a mutual fund with a ₹5,000 SIP on the 5th. */
function india(sip: Partial<Sip> | null = {}): State {
  const s = initialState('SGD');
  s.accounts.push(account('inr.bank', 'HDFC Bank', 'bank', 'INR', 10_000_000));
  s.accounts.push({ ...account('mf', 'Nifty 50 Index Fund', 'investment', 'INR'), holding: 'fund', ...(sip ? { sip: plan(sip) } : {}) });
  s.rates = [{ id: 'INR', base: 'SGD', rate: 0.0152 }];
  return s;
}
const fund = (s: State) => s.accounts.find((a) => a.id === 'mf')!;

test('a SIP falls due on its day each month, from its start up to now', () => {
  const sip = plan({ since: midnight(2026, 1, 1) });
  const due = sipDue(sip, at(2026, 4, 20));
  assert.deepEqual(due, [at(2026, 1, 5), at(2026, 2, 5), at(2026, 3, 5), at(2026, 4, 5)]);
  // Not before the day, or before the time it is taken.
  assert.deepEqual(sipDue(sip, at(2026, 1, 5, 8)), []);
  assert.deepEqual(sipDue(sip, at(2026, 1, 5, 9)), [at(2026, 1, 5)]);
  // A start after the first month's day skips that month.
  assert.deepEqual(sipDue(plan({ since: midnight(2026, 1, 6) }), at(2026, 3, 1)), [at(2026, 2, 5)]);
  // A start on the day itself includes it.
  assert.deepEqual(sipDue(plan({ since: midnight(2026, 1, 5) }), at(2026, 1, 31)), [at(2026, 1, 5)]);
  // Nothing before the start.
  assert.deepEqual(sipDue(plan({ since: midnight(2026, 6, 1) }), at(2026, 5, 31)), []);
});

test('instalments already recorded are not due again', () => {
  const sip = plan({ through: at(2026, 2, 5) });
  assert.deepEqual(sipDue(sip, at(2026, 4, 20)), [at(2026, 3, 5), at(2026, 4, 5)]);
  assert.deepEqual(sipDue(plan({ through: at(2026, 4, 5) }), at(2026, 4, 20)), []);
});

test('a SIP on the 29th to 31st uses the last day of shorter months, across years', () => {
  const due = sipDue(plan({ day: 31, since: midnight(2027, 12, 1) }), at(2028, 4, 30, 12));
  assert.deepEqual(due, [at(2027, 12, 31), at(2028, 1, 31), at(2028, 2, 29), at(2028, 3, 31), at(2028, 4, 30)]);
  assert.deepEqual(sipDue(plan({ day: 30, since: midnight(2026, 1, 1) }), at(2026, 3, 31)).map((t) => new Date(t).getDate()), [30, 28, 30]);
});

test('the next instalment is the next one after now, and never before the start', () => {
  assert.equal(nextSip(plan(), at(2026, 3, 1)), at(2026, 3, 5));
  assert.equal(nextSip(plan(), at(2026, 3, 5, 12)), at(2026, 4, 5));
  assert.equal(nextSip(plan({ since: midnight(2026, 6, 1) }), at(2026, 3, 1)), at(2026, 6, 5));
  assert.equal(nextSip(plan({ day: 31 }), at(2026, 2, 1)), at(2026, 2, 28));
  // Far beyond any plan: none left.
  assert.equal(nextSip(plan(), at(2300, 1, 1)), null);
});

test('days read as ordinals', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 11, 12, 13, 21, 22, 23, 30, 31].map(ordinal), ['1st', '2nd', '3rd', '4th', '5th', '11th', '12th', '13th', '21st', '22nd', '23rd', '30th', '31st']);
});

test('instalments are recorded as investments from the paying account, once each', () => {
  const s = india({ since: midnight(2026, 1, 1) });
  const now = at(2026, 3, 20);
  const next = runSips(s, now);
  const sips = next.txns.filter((t) => t.id.startsWith('sip.'));
  assert.deepEqual(sips.map((t) => t.id), ['sip.mf.2026-01-05', 'sip.mf.2026-02-05', 'sip.mf.2026-03-05']);
  assert.deepEqual(sips.map((t) => t.date), [at(2026, 1, 5), at(2026, 2, 5), at(2026, 3, 5)]);
  for (const t of sips) {
    assert.deepEqual([t.kind, t.accountId, t.toAccountId, t.amount, t.toAmount, t.note, t.categoryId], ['transfer', 'inr.bank', 'mf', 500_000, 500_000, 'SIP', null]);
    // Valued in the main currency at the rate saved now.
    assert.deepEqual([t.baseCurrency, t.baseAmount], ['SGD', 7_600]);
  }
  assert.equal(fund(next).sip!.through, at(2026, 3, 5));
  // The money moved: invested ₹15,000, and the bank is down by as much.
  assert.equal(balance(fund(next), next.txns), 1_500_000);
  assert.equal(balance(next.accounts.find((a) => a.id === 'inr.bank')!, next.txns), 10_000_000 - 1_500_000);
  assert.equal(investments(next, now)[0].invested, 1_500_000);
  // Running it again, or later the same month, records nothing new and changes nothing.
  assert.equal(runSips(next, now), next);
  assert.equal(runSips(next, at(2026, 3, 28)), next);
  // The next month's instalment is added when it falls due.
  const april = runSips(next, at(2026, 4, 6));
  assert.deepEqual(april.txns.filter((t) => t.id.startsWith('sip.')).map((t) => t.id).slice(-1), ['sip.mf.2026-04-05']);
  assert.equal(april.txns.length, next.txns.length + 1);
});

test('a SIP is not income or spending, so the monthly totals are untouched', () => {
  const next = runSips(india({ since: midnight(2026, 1, 1) }), at(2026, 3, 20));
  assert.deepEqual(totals(next.txns, converterFor(next), byId(next.accounts)), { income: 0, expense: 0, unconverted: 0, lent: 0, lentUnconverted: 0 });
});

test('an instalment deleted later is not recorded again', () => {
  const s = runSips(india({ since: midnight(2026, 1, 1) }), at(2026, 3, 20));
  const skipped = remove(s, 'txns', 'sip.mf.2026-02-05');
  assert.equal(skipped.txns.some((t) => t.id === 'sip.mf.2026-02-05'), false);
  assert.equal(runSips(skipped, at(2026, 3, 25)), skipped);
  assert.equal(runSips(skipped, at(2026, 4, 25)).txns.some((t) => t.id === 'sip.mf.2026-02-05'), false);
});

test('a plan edited later keeps what was recorded: a new amount applies from the next instalment', () => {
  const s = runSips(india({ since: midnight(2026, 1, 1) }), at(2026, 2, 20));
  const edited: State = { ...s, accounts: s.accounts.map((a) => (a.id === 'mf' ? { ...a, sip: { ...a.sip!, amount: 700_000 } } : a)) };
  const next = runSips(edited, at(2026, 3, 20));
  assert.deepEqual(next.txns.filter((t) => t.id.startsWith('sip.')).map((t) => t.amount), [500_000, 500_000, 700_000]);
});

test('a SIP waits when its paying account cannot pay, and records what fell due once it can', () => {
  const closed = india({ since: midnight(2026, 1, 1) });
  closed.accounts = closed.accounts.map((a) => (a.id === 'inr.bank' ? { ...a, archived: true } : a));
  assert.equal(sipSource(closed, fund(closed)), null);
  assert.equal(runSips(closed, at(2026, 3, 20)), closed);
  // Open again: the instalments that fell due meanwhile are recorded then.
  const reopened = { ...closed, accounts: closed.accounts.map((a) => (a.id === 'inr.bank' ? { ...a, archived: false } : a)) };
  assert.equal(runSips(reopened, at(2026, 3, 20)).txns.length, 3);
  // The wrong currency, an investment as the source, or a missing account also wait.
  const sgd = india(); sgd.accounts.push(account('sgd.bank', 'DBS', 'bank', 'SGD'));
  sgd.accounts = sgd.accounts.map((a) => (a.id === 'mf' ? { ...a, sip: plan({ from: 'sgd.bank' }) } : a));
  assert.equal(sipSource(sgd, fund(sgd)), null);
  const missing = india({ from: 'nobody' });
  assert.equal(sipSource(missing, fund(missing)), null);
  assert.equal(runSips(missing, at(2026, 3, 20)), missing);
});

test('archived investments, other account kinds and accounts without a plan record nothing', () => {
  const archived = india({ since: midnight(2026, 1, 1) });
  archived.accounts = archived.accounts.map((a) => (a.id === 'mf' ? { ...a, archived: true } : a));
  assert.equal(runSips(archived, at(2026, 3, 20)), archived);
  const none = india(null);
  assert.equal(runSips(none, at(2026, 3, 20)), none);
  const bank = india(); bank.accounts = bank.accounts.map((a) => (a.id === 'mf' ? { ...a, kind: 'bank' as const } : a));
  assert.equal(runSips(bank, at(2026, 3, 20)), bank);
});

test('two funds each follow their own plan', () => {
  const s = india({ since: midnight(2026, 1, 1) });
  s.accounts.push({ ...account('mf2', 'Gold Fund', 'investment', 'INR'), holding: 'fund', sip: plan({ amount: 100_000, day: 10, since: midnight(2026, 2, 1) }) });
  const next = runSips(s, at(2026, 3, 12));
  assert.deepEqual(next.txns.map((t) => t.id).sort(), ['sip.mf.2026-01-05', 'sip.mf.2026-02-05', 'sip.mf.2026-03-05', 'sip.mf2.2026-02-10', 'sip.mf2.2026-03-10']);
  assert.equal(balance(next.accounts.find((a) => a.id === 'mf2')!, next.txns), 200_000);
});

test('a SIP can run without any exchange rate, keeping its value in its own currency until one exists', () => {
  const s = india({ since: midnight(2026, 1, 1) });
  s.rates = [];
  const [first] = runSips(s, at(2026, 1, 20)).txns;
  assert.deepEqual([first.baseCurrency, first.baseAmount], ['INR', 500_000]);
});

test('backups keep a SIP, refuse a damaged one, and drop anything unknown inside it', () => {
  const s = runSips(india({ since: midnight(2026, 1, 1) }), at(2026, 3, 20));
  const restored = fromBackup(toBackup(s));
  assert.deepEqual(fund(restored).sip, fund(s).sip);
  assert.equal(restored.txns.length, s.txns.length);
  const bad = (change: (a: Account & { sip: Record<string, unknown> }) => void) => {
    const file = JSON.parse(toBackup(s));
    change(file.state.accounts.find((a: Account) => a.id === 'mf'));
    return () => fromBackup(JSON.stringify(file));
  };
  assert.throws(bad((a) => { a.sip.amount = 0; }), /bad sip/);
  assert.throws(bad((a) => { a.sip.amount = 12.5; }), /bad sip/);
  assert.throws(bad((a) => { a.sip.day = 32; }), /bad sip/);
  assert.throws(bad((a) => { a.sip.day = 0; }), /bad sip/);
  assert.throws(bad((a) => { a.sip.from = ''; }), /bad sip/);
  assert.throws(bad((a) => { a.sip.since = 1.5; }), /bad sip/);
  assert.throws(bad((a) => { delete (a.sip as Record<string, unknown>).through; }), /bad sip/);
  assert.throws(bad((a) => { (a as unknown as { sip: unknown }).sip = 'monthly'; }), /bad sip/);
  assert.throws(bad((a) => { a.sip.from = 'nobody'; }), /missing account/);
  const extra = JSON.parse(toBackup(s));
  extra.state.accounts.find((a: Account) => a.id === 'mf').sip.secret = 'x';
  assert.deepEqual(Object.keys(fromBackup(JSON.stringify(extra)).accounts.find((a) => a.id === 'mf')!.sip!).sort(), ['amount', 'day', 'from', 'since', 'through']);
  // Older backups, with no plans at all, still open.
  assert.equal(fromBackup(toBackup(india(null))).accounts.find((a) => a.id === 'mf')!.sip, undefined);
});

test('an instalment is never recorded twice, even if one with its id already exists', () => {
  // As after restoring older records, or a plan whose memory of the last instalment was lost.
  const done = runSips(india({ since: midnight(2026, 1, 1) }), at(2026, 3, 20));
  const forgot = { ...done, accounts: done.accounts.map((a) => (a.id === 'mf' ? { ...a, sip: { ...a.sip!, through: 0 } } : a)) };
  const again = runSips(forgot, at(2026, 3, 20));
  assert.equal(again.txns.length, done.txns.length);
  assert.equal(new Set(again.txns.map((t) => t.id)).size, again.txns.length);
  // And the plan remembers again, so it is left alone from here.
  assert.equal(fund(again).sip!.through, at(2026, 3, 5));
  assert.equal(runSips(again, at(2026, 3, 20)), again);
});
