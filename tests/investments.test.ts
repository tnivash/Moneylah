import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromBackup, toBackup } from '../src/core/backup.ts';
import { byType, connects, currentValue, gainLabel, gainPercent, holdingTitle, investmentFlows, investments, marketName, monthlySip, signedMoney, transferTargets } from '../src/core/investments.ts';
import { balance, byId, converterFor, totals } from '../src/core/ledger.ts';
import { account, initialState } from '../src/core/seed.ts';
import type { Account, State, Txn } from '../src/core/types.ts';

const at = (m: number, d: number, h = 12) => +new Date(2026, m - 1, d, h);
const NOW = at(12, 8);
let n = 0;
const txn = (over: Partial<Txn>): Txn => ({
  id: `i${n++}`, kind: 'transfer', date: at(12, 1), amount: 0, toAmount: 0, baseAmount: over.amount ?? 0, baseCurrency: 'SGD',
  note: '', accountId: 'account.bank', toAccountId: null, categoryId: null, ...over,
});
/** Puts `amount` into an investment from the account that uses the same currency. */
const invest = (into: string, amount: number, date: number, from = 'account.bank') => txn({ accountId: from, toAccountId: into, amount, toAmount: amount, date });
const withdraw = (from: string, amount: number, date: number, to = 'account.bank') => txn({ accountId: from, toAccountId: to, amount, toAmount: amount, date });

const fund = (id: string, name: string, currency: string, over: Partial<Account> = {}): Account => ({ ...account(id, name, 'investment', currency), holding: 'fund', ...over });

/** A Singapore bank with a stock account and an ETF, and an Indian bank with a mutual fund. */
function portfolio(): State {
  const s = initialState('SGD');
  s.accounts.push(account('inr.bank', 'HDFC', 'bank', 'INR', 5_000_000));
  s.accounts.push(fund('sg.stocks', 'Tiger Brokers', 'SGD', { holding: 'stock', opening: 100_000 }));
  s.accounts.push(fund('sg.etf', 'STI ETF', 'SGD', { holding: 'etf' }));
  s.accounts.push(fund('in.mf', 'Nifty 50 Index Fund', 'INR'));
  s.txns = [
    invest('sg.stocks', 50_000, at(12, 2)),
    invest('sg.etf', 20_000, at(12, 3)),
    invest('in.mf', 1_000_000, at(12, 4), 'inr.bank'),
    invest('in.mf', 500_000, at(12, 5), 'inr.bank'),
  ];
  return s;
}

test('investments are grouped by country, each in its own currency, and never mixed', () => {
  const markets = investments(portfolio(), NOW);
  // The main currency's market comes first.
  assert.deepEqual(markets.map((m) => [m.name, m.currency]), [['Singapore', 'SGD'], ['India', 'INR']]);
  const [sg, india] = markets;
  assert.equal(sg.invested, 170_000);
  assert.deepEqual(sg.holdings.map((h) => [h.account.name, h.invested]), [['Tiger Brokers', 150_000], ['STI ETF', 20_000]]);
  assert.equal(india.invested, 1_500_000);
  assert.deepEqual(india.holdings.map((h) => h.account.name), ['Nifty 50 Index Fund']);
  // Nothing has a value yet, so there is no gain to show.
  assert.deepEqual([sg.valued, india.valued], [false, false]);
});

test('investments follow the main currency, and leave out other accounts and archived ones', () => {
  const s = portfolio();
  s.settings.baseCurrency = 'INR';
  s.accounts.push({ ...fund('old', 'Sold out', 'SGD'), archived: true });
  assert.deepEqual(investments(s, NOW).map((m) => m.currency), ['INR', 'SGD']);
  assert.deepEqual(investments(s, NOW)[1].holdings.map((h) => h.account.id), ['sg.stocks', 'sg.etf']);
  assert.deepEqual(investments(initialState('SGD'), NOW), []);
});

test('invested is what went in less what came out, from the opening balance, up to today', () => {
  const s = portfolio();
  s.txns.push(withdraw('sg.stocks', 30_000, at(12, 6)));
  // Dated after today, so not counted yet.
  s.txns.push(invest('sg.stocks', 999_000, at(12, 20)));
  const stocks = investments(s, NOW)[0].holdings.find((h) => h.account.id === 'sg.stocks')!;
  assert.equal(stocks.invested, 100_000 + 50_000 - 30_000);
  // The same figure the account itself shows.
  assert.equal(stocks.invested, balance(s.accounts.find((a) => a.id === 'sg.stocks')!, s.txns, +new Date(2026, 11, 8, 23, 59, 59, 999)));
});

test('investing is not income or spending, and does not touch the monthly totals', () => {
  const s = portfolio();
  assert.deepEqual(totals(s.txns, converterFor(s), byId(s.accounts)), { income: 0, expense: 0, unconverted: 0, lent: 0, lentUnconverted: 0 });
});

test('the current value is as of when it was entered, and money moved since is added or taken off', () => {
  const s = portfolio();
  // Worth 1,800.00 on the 6th, against 1,500.00 put in.
  const stocks = s.accounts.find((a) => a.id === 'sg.stocks')!;
  stocks.value = 180_000;
  stocks.valueAt = at(12, 6, 9);
  assert.equal(currentValue(stocks, s.txns, NOW), 180_000);
  // 500.00 more is put in after that, so it is worth 500.00 more and the gain stays the same.
  s.txns.push(invest('sg.stocks', 50_000, at(12, 7)));
  assert.equal(currentValue(stocks, s.txns, NOW), 230_000);
  const [sg] = investments(s, NOW);
  const held = sg.holdings.find((h) => h.account.id === 'sg.stocks')!;
  assert.deepEqual([held.invested, held.value, held.gain], [200_000, 230_000, 30_000]);
  // Taking money out brings the value down by as much.
  s.txns.push(withdraw('sg.stocks', 100_000, at(12, 8, 8)));
  assert.equal(currentValue(stocks, s.txns, NOW), 130_000);
  assert.equal(investments(s, NOW)[0].holdings.find((h) => h.account.id === 'sg.stocks')!.gain, 30_000);
  // Money put in before the value was entered is already in it.
  assert.equal(currentValue(stocks, s.txns, at(12, 6, 10)), 180_000);
  // No value entered, no current value.
  assert.equal(currentValue(s.accounts.find((a) => a.id === 'sg.etf')!, s.txns, NOW), null);
});

test('a country total counts holdings without a value at what was invested in them', () => {
  const s = portfolio();
  const stocks = s.accounts.find((a) => a.id === 'sg.stocks')!;
  stocks.value = 165_000;
  stocks.valueAt = at(12, 6);
  const [sg, india] = investments(s, NOW);
  assert.equal(sg.valued, true);
  // Tiger Brokers 1,650.00 now, and the ETF's 200.00 as put in.
  assert.deepEqual([sg.invested, sg.value, sg.gain], [170_000, 185_000, 15_000]);
  assert.deepEqual([india.valued, india.value, india.gain], [false, 1_500_000, 0]);
});

test('Singapore and India gains are worked out apart', () => {
  const s = portfolio();
  const stocks = s.accounts.find((a) => a.id === 'sg.stocks')!;
  const mf = s.accounts.find((a) => a.id === 'in.mf')!;
  Object.assign(stocks, { value: 120_000, valueAt: at(12, 6) });
  Object.assign(mf, { value: 1_800_000, valueAt: at(12, 6) });
  const [sg, india] = investments(s, NOW);
  assert.equal(sg.gain, -30_000);
  assert.equal(india.gain, 300_000);
  assert.equal(gainPercent(india.gain, india.invested), 20);
});

test('gains read as signed money with a percentage', () => {
  assert.equal(gainPercent(1_000, 10_000), 10);
  assert.equal(gainPercent(-500, 10_000), -5);
  assert.equal(gainPercent(100, 0), null);
  assert.equal(gainPercent(100, -50), null);
  assert.match(gainLabel(1_000, 10_000, 'SGD'), /^\+.*10\.00 \(\+10\.0%\)$/);
  assert.match(gainLabel(-500, 10_000, 'SGD'), /^-.*5\.00 \(-5\.0%\)$/);
  assert.match(gainLabel(0, 10_000, 'INR'), /^.*0\.00 \(0\.0%\)$/);
  assert.doesNotMatch(gainLabel(0, 10_000, 'INR'), /^[+-]/);
  // Nothing invested: just the amount.
  assert.match(gainLabel(500, 0, 'SGD'), /^\+.*5\.00$/);
  assert.match(signedMoney(-1_234_500, 'INR'), /^-/);
});

test('countries and types have names, with a fallback', () => {
  assert.equal(marketName('SGD'), 'Singapore');
  assert.equal(marketName('INR'), 'India');
  assert.equal(marketName('XYZ'), 'XYZ');
  assert.deepEqual(['stock', 'fund', 'etf', 'bond', 'other'].map((k) => holdingTitle(k as never)), ['Stocks', 'Mutual fund', 'ETF', 'Bonds / FD', 'Other']);
  assert.equal(holdingTitle(undefined), 'Investment');
});

test('backups keep an investment\'s type and value, and older backups without them still open', () => {
  const s = portfolio();
  Object.assign(s.accounts.find((a) => a.id === 'in.mf')!, { value: 1_800_000, valueAt: at(12, 6) });
  const restored = fromBackup(toBackup(s));
  assert.deepEqual(restored.accounts, s.accounts);
  assert.deepEqual(investments(restored, NOW), investments(s, NOW));
  // An account from before investments had a type or value.
  const old = JSON.parse(toBackup(initialState('SGD')));
  assert.deepEqual(fromBackup(JSON.stringify(old)).accounts, initialState('SGD').accounts);
  // A damaged one is refused.
  const bad = JSON.parse(toBackup(s));
  bad.state.accounts.find((a: Account) => a.id === 'in.mf').holding = 'lottery';
  assert.throws(() => fromBackup(JSON.stringify(bad)), /bad holding/);
  bad.state.accounts.find((a: Account) => a.id === 'in.mf').holding = 'fund';
  bad.state.accounts.find((a: Account) => a.id === 'in.mf').value = 1.5;
  assert.throws(() => fromBackup(JSON.stringify(bad)), /bad value/);
});

test('money put in and taken out of investments in a period, by currency and never mixed', () => {
  const s = portfolio();
  s.txns.push(withdraw('sg.stocks', 30_000, at(12, 6)), withdraw('in.mf', 200_000, at(12, 7), 'inr.bank'));
  // Between two investments: neither put in nor taken out.
  s.txns.push(txn({ accountId: 'sg.stocks', toAccountId: 'sg.etf', amount: 10_000, toAmount: 10_000, date: at(12, 6) }));
  // An ordinary transfer, and an expense.
  s.txns.push(txn({ accountId: 'account.bank', toAccountId: 'account.cash', amount: 99_999, toAmount: 99_999, date: at(12, 6) }));
  s.txns.push(txn({ kind: 'expense', accountId: 'account.bank', amount: 5_000, date: at(12, 6) }));
  const december = { start: +new Date(2026, 11, 1), end: +new Date(2027, 0, 1) };
  const flows = investmentFlows(s, december);
  assert.deepEqual(flows.get('SGD'), { putIn: 70_000, takenOut: 30_000 });
  assert.deepEqual(flows.get('INR'), { putIn: 1_500_000, takenOut: 200_000 });
  assert.equal(flows.size, 2);
  // The start of a period is included and its end is not.
  assert.deepEqual(investmentFlows(s, { start: at(12, 2), end: at(12, 3) }).get('SGD'), { putIn: 50_000, takenOut: 0 });
  assert.equal(investmentFlows(s, { start: at(12, 1), end: at(12, 2) }).get('SGD'), undefined);
  assert.equal(investmentFlows(s, { start: +new Date(2026, 10, 1), end: december.start }).size, 0);
});

test('a country\'s investments by type, counting what each is worth now', () => {
  const s = portfolio();
  Object.assign(s.accounts.find((a) => a.id === 'sg.stocks')!, { value: 200_000, valueAt: at(12, 6) });
  s.accounts.push({ ...fund('sg.fd', 'Fixed deposit', 'SGD', { holding: 'bond' }), opening: 30_000 });
  s.accounts.push({ ...fund('sg.misc', 'Old policy', 'SGD'), holding: undefined, opening: 10_000 });
  s.accounts.push(fund('sg.empty', 'Nothing in it', 'SGD', { holding: 'other' }));
  const [sg, india] = investments(s, NOW);
  // The stocks are worth 2,000.00 now; the ETF is counted at 200.00 put in; one with nothing in it is left out.
  assert.deepEqual(byType(sg).map((t) => [t.title, t.amount]), [['Stocks', 200_000], ['Bonds / FD', 30_000], ['ETF', 20_000], ['Investment', 10_000]]);
  assert.equal(byType(sg)[3].kind, null);
  assert.deepEqual(byType(india).map((t) => [t.title, t.amount]), [['Mutual fund', 1_500_000]]);
});

test('a country\'s monthly SIP counts only plans that can pay', () => {
  const s = portfolio();
  Object.assign(s.accounts.find((a) => a.id === 'in.mf')!, { sip: { amount: 500_000, day: 5, from: 'inr.bank', since: +new Date(2026, 0, 1), through: 0 } });
  Object.assign(s.accounts.find((a) => a.id === 'sg.etf')!, { sip: { amount: 20_000, day: 3, from: 'account.bank', since: +new Date(2026, 0, 1), through: 0 } });
  const [sg, india] = investments(s, NOW);
  assert.deepEqual([monthlySip(s, sg), monthlySip(s, india)], [20_000, 500_000]);
  // Paying from a closed account, it isn't counted.
  s.accounts = s.accounts.map((a) => (a.id === 'inr.bank' ? { ...a, archived: true } : a));
  assert.equal(monthlySip(s, investments(s, NOW)[1]), 0);
  assert.equal(monthlySip(portfolio(), investments(portfolio(), NOW)[0]), 0);
});

test('Singapore accounts connect to Singapore investments and India to India, and nothing crosses over', () => {
  const s = portfolio();
  s.accounts.push(account('sg.cash', 'Cash', 'cash', 'SGD'));
  const get = (id: string) => s.accounts.find((a) => a.id === id)!;
  // Same country: connected, in either direction.
  assert.equal(connects(get('account.bank'), get('sg.stocks')), true);
  assert.equal(connects(get('sg.stocks'), get('account.bank')), true);
  assert.equal(connects(get('inr.bank'), get('in.mf')), true);
  assert.equal(connects(get('in.mf'), get('inr.bank')), true);
  // Across countries: not, in either direction, and not between two investments either.
  assert.equal(connects(get('account.bank'), get('in.mf')), false);
  assert.equal(connects(get('in.mf'), get('account.bank')), false);
  assert.equal(connects(get('inr.bank'), get('sg.stocks')), false);
  assert.equal(connects(get('sg.stocks'), get('in.mf')), false);
  assert.equal(connects(get('sg.stocks'), get('sg.etf')), true);
  // Singapore dollars may pay for US stocks, and US stocks pay out to them, but not India.
  const us: Account = { ...get('sg.stocks'), id: 'us.stocks', currency: 'USD' };
  assert.equal(connects(get('account.bank'), us), true);
  assert.equal(connects(us, get('account.bank')), true);
  assert.equal(connects(get('inr.bank'), us), false);
  // Ordinary accounts are free to move money between countries, as before.
  assert.equal(connects(get('account.bank'), get('inr.bank')), true);
  // Nothing chosen yet.
  assert.equal(connects(undefined, get('in.mf')), true);
  assert.equal(connects(get('in.mf'), undefined), true);

  // What a transfer can go to: from a Singapore bank, Singapore investments but not Indian ones.
  const ids = (list: Account[]) => list.map((a) => a.id);
  assert.deepEqual(ids(transferTargets(s.accounts, get('account.bank'))), ['account.cash', 'inr.bank', 'sg.stocks', 'sg.etf', 'sg.cash']);
  // From an Indian bank, Indian investments only.
  assert.deepEqual(ids(transferTargets(s.accounts, get('inr.bank'))), ['account.cash', 'account.bank', 'in.mf', 'sg.cash']);
  // From an investment, only accounts of its own country.
  assert.deepEqual(ids(transferTargets(s.accounts, get('in.mf'))), ['inr.bank']);
  assert.deepEqual(ids(transferTargets(s.accounts, get('sg.stocks'))), ['account.cash', 'account.bank', 'sg.etf', 'sg.cash']);
  // An older record keeps its destination, so it still opens.
  assert.equal(ids(transferTargets(s.accounts, get('account.bank'), 'in.mf')).includes('in.mf'), true);
  // The source itself is never a target.
  assert.equal(ids(transferTargets(s.accounts, get('account.bank'))).includes('account.bank'), false);
});
