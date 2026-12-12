import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromBackup, toBackup } from '../src/core/backup.ts';
import { currentValue } from '../src/core/investments.ts';
import { account, initialState } from '../src/core/seed.ts';
import { applyQuote, daysOld, flowsSince, formatPrice, fundSearchUrl, needsHistory, parseMf, parseMfSearch, parsePrice, parseStockSearch, parseYahoo, priceOn, priceRequest, STALE_DAYS, unitsText, worth, type Found } from '../src/core/prices.ts';
import type { Account, PriceLink, State, Txn } from '../src/core/types.ts';

const at = (m: number, d: number, h = 12) => +new Date(2026, m - 1, d, h);
let n = 0;
const txn = (over: Partial<Txn>): Txn => ({ id: `p${n++}`, kind: 'transfer', date: at(12, 1), amount: 0, toAmount: 0, baseAmount: 0, baseCurrency: 'SGD', note: '', accountId: 'bank', toAccountId: null, categoryId: null, ...over });
const link = (over: Partial<PriceLink> = {}): PriceLink => ({ source: 'mfapi', code: '118347', name: 'Nifty 50 Index Fund', units: 100, unitsAt: at(12, 1, 0), ...over });
const fund = (over: Partial<Account> = {}): Account => ({ ...account('mf', 'Nifty 50', 'investment', 'INR'), holding: 'fund', link: link(), ...over });

// Replies shaped like the real ones from mfapi.in and Yahoo Finance.
const mfLatest = { meta: { fund_house: 'IDBI Mutual Fund', scheme_code: 118347, scheme_name: 'IDBI NIFTY 50  Index Fund Growth Direct' }, data: [{ date: '27-07-2023', nav: '39.40420' }], status: 'SUCCESS' };
const mfRange = { meta: {}, data: [{ date: '08-12-2026', nav: '40.0000' }, { date: '07-12-2026', nav: '39.0000' }, { date: '04-12-2026', nav: '38.0000' }], status: 'SUCCESS' };
/** Seconds since 1970 for 8 am UTC, which is 4 pm in Singapore, on a December 2026 day. */
const sec = (d: number, h = 8, min = 0) => Date.UTC(2026, 11, d, h, min) / 1000;
const yahoo = (over: Record<string, unknown> = {}, stamps = [sec(2), sec(3), sec(4)], closes: (number | null)[] = [64.2, null, 64.79]) => ({
  chart: { result: [{ meta: { currency: 'SGD', symbol: 'D05.SI', longName: 'DBS Group Holdings Ltd', shortName: 'DBS', regularMarketPrice: 64.79, regularMarketTime: sec(4), gmtoffset: 28800, ...over }, timestamp: stamps, indicators: { quote: [{ close: closes }] } }], error: null },
});

test('a mutual fund price is read from the latest NAV, with its date and name', () => {
  const found = parseMf(mfLatest);
  assert.deepEqual(found.quote, { price: 39.4042, day: '2023-07-27', currency: 'INR', name: 'IDBI NIFTY 50  Index Fund Growth Direct' });
  assert.deepEqual(found.history, []);
  // Earlier prices come back newest first and are put oldest first.
  assert.deepEqual(parseMf(mfLatest, mfRange).history, [{ day: '2026-12-04', price: 38 }, { day: '2026-12-07', price: 39 }, { day: '2026-12-08', price: 40 }]);
  // No price yet, an error reply, or a damaged one, is refused.
  assert.throws(() => parseMf({ ...mfLatest, data: [] }), /No price was found for that fund code/);
  assert.throws(() => parseMf({ ...mfLatest, status: 'ERROR' }), /unexpected reply/);
  assert.throws(() => parseMf({ ...mfLatest, data: [{ date: '2023-07-27', nav: '39.4' }] }), /date/);
  assert.throws(() => parseMf({ ...mfLatest, data: [{ date: '27-07-2023', nav: 'N.A.' }] }), /price/);
  assert.throws(() => parseMf({ ...mfLatest, data: [{ date: '27-07-2023', nav: '0' }] }), /price/);
  assert.throws(() => parseMf(null), /unexpected reply/);
});

test('fund search results become codes and names, ignoring odd rows', () => {
  const rows = [{ schemeCode: 118347, schemeName: 'IDBI NIFTY 50  Index Fund Growth Direct ' }, { schemeCode: '118348', schemeName: 'Nifty Next 50' }, { schemeCode: null, schemeName: 'x' }, { schemeName: 'y' }, 'z'];
  assert.deepEqual(parseMfSearch(rows), [{ code: '118347', name: 'IDBI NIFTY 50  Index Fund Growth Direct' }, { code: '118348', name: 'Nifty Next 50' }]);
  assert.deepEqual(parseMfSearch([]), []);
  assert.throws(() => parseMfSearch({ error: 'x' }), /unexpected reply/);
});

test('a stock quote carries its currency, name and day in the exchange\'s own time, and closes skip shut days', () => {
  const found = parseYahoo(yahoo());
  assert.deepEqual(found.quote, { price: 64.79, day: '2026-12-04', currency: 'SGD', name: 'DBS Group Holdings Ltd' });
  // The 3rd has no close, so it is left out.
  assert.deepEqual(found.history, [{ day: '2026-12-02', price: 64.2 }, { day: '2026-12-04', price: 64.79 }]);
  // The day follows the exchange: 17:30 UTC on the 5th is already the 6th in Singapore, and 15:59 UTC is still the 5th.
  assert.equal(parseYahoo(yahoo({ regularMarketTime: sec(5, 17, 30) })).quote.day, '2026-12-06');
  assert.equal(parseYahoo(yahoo({ regularMarketTime: sec(5, 15, 59) })).quote.day, '2026-12-05');
  assert.equal(parseYahoo(yahoo({ gmtoffset: 0, regularMarketTime: sec(5, 17, 30) })).quote.day, '2026-12-05');
  // Falls back through the shorter name to the symbol.
  assert.equal(parseYahoo(yahoo({ longName: undefined })).quote.name, 'DBS');
  assert.equal(parseYahoo(yahoo({ longName: undefined, shortName: undefined })).quote.name, 'D05.SI');
  assert.equal(parseYahoo(yahoo({ currency: undefined })).quote.currency, null);
  // No such symbol: the service's own reason is passed on. Damaged replies are refused.
  assert.throws(() => parseYahoo({ chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } }), /No price was found: No data found/);
  assert.throws(() => parseYahoo({ chart: { result: null, error: null } }), /no such symbol/);
  assert.throws(() => parseYahoo(null), /no such symbol/);
  assert.throws(() => parseYahoo(yahoo({ regularMarketPrice: 0 })), /price/);
  assert.throws(() => parseYahoo(yahoo({ regularMarketTime: 'now' })), /price/);
  // Without any history asked for there is none.
  assert.deepEqual(parseYahoo({ chart: { result: [{ meta: yahoo().chart.result[0].meta }] } }).history, []);
});

test('the price on a day is that day\'s, else the last one before it', () => {
  const history = [{ day: '2026-12-02', price: 10 }, { day: '2026-12-04', price: 12 }, { day: '2026-12-08', price: 16 }];
  assert.equal(priceOn(history, at(12, 4)), 12);
  assert.equal(priceOn(history, at(12, 5)), 12);
  assert.equal(priceOn(history, at(12, 7, 23)), 12);
  assert.equal(priceOn(history, at(12, 8, 0)), 16);
  assert.equal(priceOn(history, at(12, 30)), 16);
  // Before the first, the first. With no history, nothing.
  assert.equal(priceOn(history, at(11, 1)), 10);
  assert.equal(priceOn([], at(12, 4)), undefined);
});

test('flows are money that went into or out of an account after a moment, up to another', () => {
  const a = fund();
  const txns = [
    txn({ accountId: 'bank', toAccountId: 'mf', amount: 5_000, toAmount: 5_000, date: at(12, 3) }),
    txn({ accountId: 'mf', toAccountId: 'bank', amount: 2_000, toAmount: 2_000, date: at(12, 5) }),
    txn({ kind: 'income', accountId: 'mf', amount: 300, date: at(12, 6) }),
    txn({ kind: 'expense', accountId: 'mf', amount: 100, date: at(12, 6, 13) }),
    txn({ accountId: 'bank', toAccountId: 'other', amount: 999, toAmount: 999, date: at(12, 6) }),
    txn({ accountId: 'bank', toAccountId: 'mf', amount: 7_000, toAmount: 7_000, date: at(11, 30) }),
    txn({ accountId: 'bank', toAccountId: 'mf', amount: 8_000, toAmount: 8_000, date: at(12, 20) }),
    // Exactly when the units were last counted it is already in them; exactly now it is not yet.
    txn({ accountId: 'bank', toAccountId: 'mf', amount: 1_111, toAmount: 1_111, date: at(12, 1, 0) }),
    txn({ accountId: 'bank', toAccountId: 'mf', amount: 2_222, toAmount: 2_222, date: at(12, 9) }),
  ];
  assert.deepEqual(flowsSince(a, txns, at(12, 1, 0), at(12, 9)), [{ at: at(12, 3), money: 5_000 }, { at: at(12, 5), money: -2_000 }, { at: at(12, 6), money: 300 }, { at: at(12, 6, 13), money: -100 }, { at: at(12, 9), money: 2_222 }]);
  assert.equal(needsHistory(a, txns, at(12, 9)), at(12, 3));
  assert.equal(needsHistory(a, [], at(12, 9)), null);
  assert.equal(needsHistory({ ...a, link: undefined }, txns, at(12, 9)), null);
});

test('the value is units times the latest price, and money moved since becomes units at that day\'s price', () => {
  const a = fund({ link: link({ units: 100, unitsAt: at(12, 1, 0) }) });
  const found: Found = parseMf(mfLatest, mfRange);
  // Latest price 39.4042 on its day; with no flows the value is just 100 units.
  const plain = applyQuote(a, [], { ...found, quote: { ...found.quote, price: 40, day: '2026-12-08' } }, at(12, 9));
  assert.equal(plain.value, 400_000);
  // The units entered are kept; the units held now are noted beside them.
  assert.deepEqual([plain.valueAt, plain.link!.units, plain.link!.unitsAt, plain.link!.held, plain.link!.price, plain.link!.priceDay, plain.link!.fetchedAt], [at(12, 9), 100, at(12, 1, 0), 100, 40, '2026-12-08', at(12, 9)]);
  // ₹3,800 put in on the 4th at NAV 38 buys 100 units; ₹3,900 taken out on the 7th at NAV 39 sells 100.
  const txns = [txn({ toAccountId: 'mf', accountId: 'bank', amount: 380_000, toAmount: 380_000, date: at(12, 4, 10) }), txn({ accountId: 'mf', toAccountId: 'bank', amount: 390_000, toAmount: 390_000, date: at(12, 7, 10) })];
  const moved = applyQuote(a, txns, { ...found, quote: { ...found.quote, price: 40, day: '2026-12-08' } }, at(12, 9));
  assert.equal(moved.link!.held, 100);
  assert.equal(moved.value, 400_000);
  // Only the first: 200 units at 40.
  const bought = applyQuote(a, txns.slice(0, 1), { ...found, quote: { ...found.quote, price: 40, day: '2026-12-08' } }, at(12, 9));
  assert.equal(bought.link!.held, 200);
  assert.equal(bought.value, 800_000);
  // Without history for the day, the latest price stands in.
  const guessed = applyQuote(a, txns.slice(0, 1), { quote: { ...found.quote, price: 40, day: '2026-12-08' }, history: [] }, at(12, 9));
  assert.equal(guessed.link!.held, 100 + 3_800 / 40);
  // Flows from before the units were counted are not added again.
  const early = applyQuote(a, [txn({ toAccountId: 'mf', accountId: 'bank', amount: 999_999, toAmount: 999_999, date: at(11, 15) })], { ...found, quote: { ...found.quote, price: 40, day: '2026-12-08' } }, at(12, 9));
  assert.equal(early.link!.held, 100);
  // Applied again later it keeps counting from there, and the account's own figures follow.
  const later = applyQuote(plain, [], { ...found, quote: { ...found.quote, price: 44, day: '2026-12-09' } }, at(12, 10));
  assert.equal(later.value, 440_000);
  assert.equal(currentValue(later, [], at(12, 10)), 440_000);
  // A purchase entered after a lookup but dated before it is still counted at the next one.
  const late = applyQuote(plain, txns.slice(0, 1), { ...found, quote: { ...found.quote, price: 40, day: '2026-12-08' } }, at(12, 10));
  assert.equal(late.link!.held, 200);
  assert.equal(late.value, 800_000);
});

test('units cannot go below none, and the whole thing refuses a price in another currency or too large to hold', () => {
  const a = fund({ link: link({ units: 10 }) });
  const sold = applyQuote(a, [txn({ accountId: 'mf', toAccountId: 'bank', amount: 99_999_900, toAmount: 99_999_900, date: at(12, 3) })], { quote: { price: 40, day: '2026-12-08', currency: 'INR', name: '' }, history: [] }, at(12, 9));
  assert.deepEqual([sold.link!.held, sold.value], [0, 0]);
  assert.throws(() => applyQuote(a, [], { quote: { price: 40, day: '2026-12-08', currency: 'USD', name: '' }, history: [] }, at(12, 9)), /in USD, but this investment uses INR/);
  // London stocks are quoted in pence: never taken for pounds.
  assert.throws(() => applyQuote(fund({ ...account('uk', 'UK', 'investment', 'GBP'), link: link({ source: 'yahoo', code: 'VOD.L' }) }), [], { quote: { price: 70, day: '2026-12-08', currency: 'GBp', name: '' }, history: [] }, at(12, 9)), /in GBp, but this investment uses GBP/);
  // A quote that doesn't say its currency is accepted.
  assert.doesNotThrow(() => applyQuote(a, [], { quote: { price: 40, day: '2026-12-08', currency: null, name: '' }, history: [] }, at(12, 9)));
  assert.throws(() => applyQuote(fund({ link: link({ units: 1e18 }) }), [], { quote: { price: 40, day: '2026-12-08', currency: 'INR', name: '' }, history: [] }, at(12, 9)), /too large/);
  assert.throws(() => applyQuote({ ...a, link: undefined }, [], { quote: { price: 40, day: '2026-12-08', currency: 'INR', name: '' }, history: [] }, at(12, 9)), /no live price/);
});

test('prices in currencies without cents and with three decimals scale properly', () => {
  const yen = applyQuote({ ...account('jp', 'Japan', 'investment', 'JPY'), link: link({ source: 'yahoo', code: '7203.T', units: 3 }) }, [], { quote: { price: 2500.5, day: '2026-12-08', currency: 'JPY', name: '' }, history: [] }, at(12, 9));
  assert.equal(yen.value, 7502);
  const dinar = applyQuote({ ...account('kw', 'Kuwait', 'investment', 'KWD'), link: link({ source: 'yahoo', code: 'X', units: 2 }) }, [], { quote: { price: 1.2345, day: '2026-12-08', currency: 'KWD', name: '' }, history: [] }, at(12, 9));
  assert.equal(dinar.value, 2469);
});

test('a price this many days old is flagged, counting whole days across clock changes', () => {
  assert.equal(daysOld('2026-12-09', at(12, 9, 23)), 0);
  assert.equal(daysOld('2026-12-08', at(12, 9, 0)), 1);
  assert.equal(daysOld('2023-07-27', at(12, 9)), 1231);
  // Across the day clocks change in a place that has them, still whole days.
  assert.equal(daysOld('2026-03-28', +new Date(2026, 2, 30, 12)), 2);
  assert.equal(daysOld('2026-10-24', +new Date(2026, 9, 26, 12)), 2);
  assert.equal(STALE_DAYS, 10);
});

test('backups keep a live price link, refuse a damaged one, and drop anything unknown inside it', () => {
  const s: State = initialState('SGD');
  s.accounts.push(account('inr', 'HDFC', 'bank', 'INR'));
  s.accounts.push(fund({ link: link({ price: 40, priceDay: '2026-12-08', fetchedAt: at(12, 9) }) }));
  s.accounts.push({ ...account('sg', 'DBS', 'investment', 'SGD'), link: link({ source: 'yahoo', code: 'D05.SI', units: 12.5 }) });
  const restored = fromBackup(toBackup(s));
  assert.deepEqual(restored.accounts.find((a) => a.id === 'mf')!.link, s.accounts.find((a) => a.id === 'mf')!.link);
  // Only what was set comes back: no empty price fields.
  assert.deepEqual(Object.keys(restored.accounts.find((a) => a.id === 'sg')!.link!).sort(), ['code', 'name', 'source', 'units', 'unitsAt']);
  const bad = (change: (l: Record<string, unknown>) => void) => {
    const file = JSON.parse(toBackup(s));
    change(file.state.accounts.find((a: Account) => a.id === 'mf').link);
    return () => fromBackup(JSON.stringify(file));
  };
  assert.throws(bad((l) => { l.source = 'google'; }), /bad link/);
  assert.throws(bad((l) => { l.code = ''; }), /bad link/);
  assert.throws(bad((l) => { l.code = 'x'.repeat(61); }), /bad link/);
  assert.throws(bad((l) => { l.units = -1; }), /bad link/);
  assert.throws(bad((l) => { l.units = 'many'; }), /bad link/);
  assert.throws(bad((l) => { l.unitsAt = 1.5; }), /bad link/);
  assert.throws(bad((l) => { l.price = 0; }), /bad link/);
  assert.throws(bad((l) => { l.priceDay = 'yesterday'; }), /bad link/);
  assert.throws(bad((l) => { l.fetchedAt = 'now'; }), /bad link/);
  assert.throws(bad((l) => { delete l.name; }), /bad link/);
  const extra = JSON.parse(toBackup(s));
  extra.state.accounts.find((a: Account) => a.id === 'mf').link.token = 'secret';
  assert.equal('token' in fromBackup(JSON.stringify(extra)).accounts.find((a) => a.id === 'mf')!.link!, false);
  // Older backups with no links still open.
  assert.equal(fromBackup(toBackup(initialState('SGD'))).accounts.every((a) => a.link === undefined), true);
});

test('the addresses asked for a price carry only the fund code or stock symbol', () => {
  const now = at(12, 9, 14);
  // A fund: the latest price, and when money moved, the days since a week before.
  assert.deepEqual(priceRequest('mfapi', '118347', null, now), { latest: 'https://api.mfapi.in/mf/118347/latest' });
  assert.deepEqual(priceRequest('mfapi', ' 118347 ', at(12, 4), now), { latest: 'https://api.mfapi.in/mf/118347/latest', earlier: 'https://api.mfapi.in/mf/118347?startDate=2026-11-27&endDate=2026-12-09' });
  // A stock: one address, for a few days or for the days since a week before money moved.
  assert.equal(priceRequest('yahoo', 'D05.SI', null, now).latest, 'https://query1.finance.yahoo.com/v8/finance/chart/D05.SI?range=5d&interval=1d');
  const since = new URL(priceRequest('yahoo', 'D05.SI', at(12, 4), now).latest);
  assert.equal(Number(since.searchParams.get('period1')) * 1000, at(12, 4) - 7 * 86_400_000);
  assert.equal(Number(since.searchParams.get('period2')) * 1000, Math.floor((now + 86_400_000) / 1000) * 1000);
  assert.equal(since.searchParams.get('interval'), '1d');
  // Odd characters are encoded, so a symbol can't alter the address.
  assert.equal(priceRequest('yahoo', '^NSEI', null, now).latest.includes('/chart/%5ENSEI?'), true);
  assert.equal(priceRequest('yahoo', 'A/B?x=1&y=2', null, now).latest.includes('/chart/A%2FB%3Fx%3D1%26y%3D2?'), true);
  assert.equal(priceRequest('mfapi', '1/../2', null, now).latest, 'https://api.mfapi.in/mf/1%2F..%2F2/latest');
  // Nothing but the code, the dates and the service itself is in any of them.
  for (const url of [priceRequest('mfapi', '118347', at(12, 4), now).earlier!, priceRequest('yahoo', 'D05.SI', at(12, 4), now).latest, fundSearchUrl('nifty 50')]) {
    assert.match(url, /^https:\/\/(api\.mfapi\.in|query1\.finance\.yahoo\.com)\//);
  }
  assert.equal(fundSearchUrl('  nifty 50 & more '), 'https://api.mfapi.in/mf/search?q=nifty%2050%20and%20more');
  assert.equal(fundSearchUrl('HDFC Pharma & Healthcare - Direct'), 'https://api.mfapi.in/mf/search?q=HDFC%20Pharma%20and%20Healthcare%20Direct');
});

test('a reply is read by the service it came from', () => {
  assert.equal(parsePrice('mfapi', mfLatest).quote.currency, 'INR');
  assert.equal(parsePrice('yahoo', yahoo()).quote.currency, 'SGD');
  assert.equal(parsePrice('mfapi', mfLatest, mfRange).history.length, 3);
  assert.throws(() => parsePrice('yahoo', mfLatest), /no such symbol/);
  assert.throws(() => parsePrice('mfapi', yahoo()), /unexpected reply/);
});

test('what units are worth, and how prices and units read', () => {
  assert.equal(worth(100, 40, 'INR'), 400_000);
  assert.equal(worth(12.5, 64.79, 'SGD'), 80_988);
  assert.equal(worth(0.001, 253.8893, 'INR'), 25);
  assert.equal(worth(3, 2500.5, 'JPY'), 7_502);
  assert.equal(worth(2, 1.2345, 'KWD'), 2_469);
  assert.equal(unitsText(100), '100');
  assert.equal(unitsText(12.500), '12.5');
  assert.equal(unitsText(0.1 + 0.2), '0.3');
  assert.equal(unitsText(1234.5678901), '1234.56789');
  assert.match(formatPrice(253.8893, 'INR'), /253\.8893$/);
  assert.match(formatPrice(64.79, 'SGD'), /64\.79$/);
  assert.match(formatPrice(2500, 'JPY'), /2,500$/);
});

test('stock search keeps stocks and ETFs, with their exchange, and skips the rest', () => {
  const found = parseStockSearch({ quotes: [
    { symbol: 'TATASTEEL.NS', shortname: 'TATA STEEL LIMITED', longname: 'Tata Steel Limited', exchDisp: 'NSE', quoteType: 'EQUITY' },
    { symbol: 'SPY', shortname: 'SPDR S&P 500', quoteType: 'ETF' },
    { symbol: 'TATASTEEL.NS240', shortname: 'Option', quoteType: 'OPTION' },
  ] });
  assert.deepEqual(found, [{ code: 'TATASTEEL.NS', name: 'Tata Steel Limited', exchange: 'NSE' }, { code: 'SPY', name: 'SPDR S&P 500', exchange: '' }]);
  assert.throws(() => parseStockSearch({}));
});
