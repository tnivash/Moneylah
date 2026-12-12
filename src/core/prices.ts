import type { Account, PriceSource, Txn } from './types.ts';
import { localDay } from './csv.ts';
import { MAX_MINOR, digits } from './money.ts';

/** One price for one day, as YYYY-MM-DD. */
export interface DayPrice { day: string; price: number }

export interface Quote {
  price: number;
  /** The day the price is for, which may be earlier than today. */
  day: string;
  /** The currency the price is in, when the service says. */
  currency: string | null;
  name: string;
}

export interface Found { quote: Quote; /** Oldest first. Empty when no history was asked for. */ history: DayPrice[] }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const fail = (what: string): never => { throw new Error(`The price service sent an unexpected reply (${what}).`); };

/** "27-07-2023" as "2023-07-27". */
function mfDay(text: unknown): string {
  const m = typeof text === 'string' ? /^(\d{2})-(\d{2})-(\d{4})$/.exec(text) : null;
  return m ? `${m[3]}-${m[2]}-${m[1]}` : fail('date');
}

/** Mutual fund prices from mfapi.in: newest first in the reply, oldest first here. */
function mfEntries(reply: unknown): DayPrice[] {
  if (!isObject(reply) || reply.status !== 'SUCCESS' || !Array.isArray(reply.data)) return fail('fund');
  return reply.data
    .map((row): DayPrice => {
      const nav = isObject(row) ? Number(row.nav) : NaN;
      return { day: mfDay(isObject(row) ? row.date : null), price: positive(nav) ? nav : fail('price') };
    })
    .sort((a, b) => a.day.localeCompare(b.day));
}

/** The latest price, from `/mf/{code}/latest`, and the earlier ones, from `/mf/{code}?startDate=…`. */
export function parseMf(latest: unknown, earlier?: unknown): Found {
  const entries = mfEntries(latest);
  const last = entries[entries.length - 1];
  // A code that matches no fund comes back as an empty reply.
  if (!last) throw new Error('No price was found for that fund code.');
  const meta = isObject(latest) && isObject(latest.meta) ? latest.meta : {};
  const history = earlier === undefined ? [] : mfEntries(earlier);
  return { quote: { price: last.price, day: last.day, currency: 'INR', name: typeof meta.scheme_name === 'string' ? meta.scheme_name : '' }, history };
}

/** Funds that match a search: their codes and names. */
export function parseMfSearch(reply: unknown): { code: string; name: string }[] {
  if (!Array.isArray(reply)) return fail('search');
  return reply.flatMap((row) => (isObject(row) && (typeof row.schemeCode === 'number' || typeof row.schemeCode === 'string') && typeof row.schemeName === 'string' ? [{ code: String(row.schemeCode), name: row.schemeName.trim() }] : []));
}

/** Stocks and ETFs that match a search: their symbols and names, with the exchange. */
export function parseStockSearch(reply: unknown): { code: string; name: string; exchange: string }[] {
  const quotes = isObject(reply) && Array.isArray(reply.quotes) ? reply.quotes : fail('search');
  return quotes.flatMap((row) => {
    if (!isObject(row) || typeof row.symbol !== 'string' || (row.quoteType !== 'EQUITY' && row.quoteType !== 'ETF')) return [];
    const name = [row.longname, row.shortname].find((n): n is string => typeof n === 'string' && n.trim() !== '') ?? row.symbol;
    return [{ code: row.symbol, name: name.trim(), exchange: typeof row.exchDisp === 'string' ? row.exchDisp : '' }];
  });
}

/** A stock quote and its daily closes from Yahoo Finance's chart service. */
export function parseYahoo(reply: unknown): Found {
  const chart = isObject(reply) && isObject(reply.chart) ? reply.chart : null;
  const result = chart && Array.isArray(chart.result) ? chart.result[0] : null;
  if (!isObject(result) || !isObject(result.meta)) {
    const reason = chart && isObject(chart.error) && typeof chart.error.description === 'string' ? chart.error.description : 'no such symbol';
    throw new Error(`No price was found: ${reason}.`);
  }
  const meta = result.meta;
  const offset = typeof meta.gmtoffset === 'number' ? meta.gmtoffset : 0;
  const dayOf = (seconds: number) => new Date((seconds + offset) * 1000).toISOString().slice(0, 10);
  const price = meta.regularMarketPrice;
  const time = meta.regularMarketTime;
  if (!positive(price) || typeof time !== 'number') return fail('price');
  const stamps = Array.isArray(result.timestamp) ? result.timestamp : [];
  const quotes = isObject(result.indicators) && Array.isArray(result.indicators.quote) && isObject(result.indicators.quote[0]) ? result.indicators.quote[0] : {};
  const closes = Array.isArray(quotes.close) ? quotes.close : [];
  const history: DayPrice[] = [];
  stamps.forEach((stamp, i) => {
    const close = closes[i];
    // Days the market was shut have no close.
    if (typeof stamp === 'number' && positive(close)) history.push({ day: dayOf(stamp), price: close });
  });
  const name = typeof meta.longName === 'string' ? meta.longName : typeof meta.shortName === 'string' ? meta.shortName : typeof meta.symbol === 'string' ? meta.symbol : '';
  return { quote: { price, day: dayOf(time), currency: typeof meta.currency === 'string' ? meta.currency : null, name }, history: history.sort((a, b) => a.day.localeCompare(b.day)) };
}

const DAY = 86_400_000;
/** History is asked for from a few days before the first money moved, to cover weekends and holidays. */
const MARGIN = 7 * DAY;

/**
 * The web addresses to ask for a price. Only the fund code or stock symbol goes in them: never an amount, a name or
 * anything else about the person. `since` is when money last moved, if it did, so those days' prices come too.
 */
export function priceRequest(source: PriceSource, code: string, since: number | null, now: number): { latest: string; earlier?: string } {
  const symbol = encodeURIComponent(code.trim());
  if (source === 'mfapi') {
    return {
      latest: `https://api.mfapi.in/mf/${symbol}/latest`,
      ...(since === null ? {} : { earlier: `https://api.mfapi.in/mf/${symbol}?startDate=${localDay(since - MARGIN)}&endDate=${localDay(now)}` }),
    };
  }
  const range = since === null ? 'range=5d&interval=1d' : `period1=${Math.floor((since - MARGIN) / 1000)}&period2=${Math.floor((now + DAY) / 1000)}&interval=1d`;
  return { latest: `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?${range}` };
}

/** Reads the replies to `priceRequest`. */
export const parsePrice = (source: PriceSource, latest: unknown, earlier?: unknown): Found => (source === 'mfapi' ? parseMf(latest, earlier) : parseYahoo(latest));

/** The address that searches India's mutual funds by name. */
export const stockSearchUrl = (query: string) => `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query.trim())}&quotesCount=10&newsCount=0&listsCount=0`;
/** Fund names spell "&" as "and" and skip other punctuation, so the words typed are cleaned to match. */
const fundWords = (query: string) => query.replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const fundSearchUrl = (query: string) => `https://api.mfapi.in/mf/search?q=${encodeURIComponent(fundWords(query))}`;

/** The price on `at`'s day, or the last one before it. Before the first, that first one. Undefined with no history. */
export function priceOn(history: DayPrice[], at: number): number | undefined {
  if (!history.length) return undefined;
  const day = localDay(at);
  for (let i = history.length - 1; i >= 0; i--) if (history[i].day <= day) return history[i].price;
  return history[0].price;
}

/** What `units` are worth at `price`, in the smallest unit of `currency`. */
export const worth = (units: number, price: number, currency: string) => Math.round(units * price * 10 ** digits(currency));

/** Money that went into (positive) or out of (negative) an account after `after`, up to `upTo`, oldest first. */
export function flowsSince(account: Account, txns: Txn[], after: number, upTo: number): { at: number; money: number }[] {
  return txns
    .filter((t) => t.date > after && t.date <= upTo)
    .map((t) => ({
      at: t.date,
      money: (t.accountId === account.id ? (t.kind === 'income' ? t.amount : -t.amount) : 0) + (t.kind === 'transfer' && t.toAccountId === account.id ? t.toAmount : 0),
    }))
    .filter((f) => f.money !== 0)
    .sort((a, b) => a.at - b.at);
}

/** The oldest flow that history is needed for, or null when there is none. */
export const needsHistory = (account: Account, txns: Txn[], now: number): number | null =>
  account.link ? (flowsSince(account, txns, account.link.unitsAt, now)[0]?.at ?? null) : null;

/**
 * Prices an investment at `found`: the units held, plus what money moved since was worth in units on its day, at the latest
 * price. Sets its value to that, as of now. Throws when the price isn't in the investment's currency, as with London
 * stocks quoted in pence, so a price is never wrong by a factor of 100.
 */
export function applyQuote(account: Account, txns: Txn[], found: Found, now = Date.now()): Account {
  const link = account.link;
  if (!link) throw new Error('This investment has no live price set up.');
  const { quote, history } = found;
  if (quote.currency !== null && quote.currency !== account.currency) throw new Error(`The price is in ${quote.currency}, but this investment uses ${account.currency}.`);
  const scale = 10 ** digits(account.currency);
  let units = link.units;
  for (const { at, money } of flowsSince(account, txns, link.unitsAt, now)) units += money / scale / (priceOn(history, at) ?? quote.price);
  units = Math.max(0, units);
  const value = worth(units, quote.price, account.currency);
  if (!Number.isSafeInteger(value) || value > MAX_MINOR) throw new Error('The value worked out is too large.');
  // The units entered stay as they are, so the next lookup counts every flow since then again, including late ones.
  return { ...account, value, valueAt: now, link: { ...link, held: units, price: quote.price, priceDay: quote.day, fetchedAt: now } };
}

/** Whole days between a price's day and now, for noticing a fund that no longer publishes. */
export function daysOld(priceDay: string, now = Date.now()): number {
  const [y, m, d] = priceDay.split('-').map(Number);
  // Rounded, because a day is 23 or 25 hours where the clocks change.
  return Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(y, m - 1, d).getTime()) / 86_400_000);
}

/** A price this many days old, or older, is flagged: markets close for long weekends, but not for weeks. */
export const STALE_DAYS = 10;

/** A price per unit, with up to four decimals because fund prices have them, such as ₹253.8893. */
export const formatPrice = (price: number, code: string) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency: code, minimumFractionDigits: digits(code), maximumFractionDigits: Math.max(digits(code), 4) }).format(price);

/** Units or shares as typed or shown: up to six decimals, with no trailing zeros. */
export const unitsText = (units: number) => String(Number(units.toFixed(6)));
