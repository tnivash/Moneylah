import type { Account, HoldingKind, State, Txn } from './types.ts';
import { balance, endOfDay } from './ledger.ts';
import { format } from './money.ts';
import { sipSource } from './sip.ts';

/** The country each currency belongs to, so investments are kept apart by market. */
const MARKETS: Record<string, string> = {
  SGD: 'Singapore', INR: 'India', USD: 'United States', MYR: 'Malaysia', IDR: 'Indonesia', AUD: 'Australia', CAD: 'Canada', CHF: 'Switzerland',
  CNY: 'China', HKD: 'Hong Kong', JPY: 'Japan', KRW: 'South Korea', THB: 'Thailand', VND: 'Vietnam', PHP: 'Philippines', TWD: 'Taiwan',
  NZD: 'New Zealand', AED: 'UAE', SAR: 'Saudi Arabia', LKR: 'Sri Lanka', GBP: 'United Kingdom', EUR: 'Europe',
};
export const marketName = (currency: string) => MARKETS[currency] ?? currency;

/** Where people usually invest in each country, offered as a starting point when adding an investment. */
export const BROKERS: Record<string, { name: string; holding: HoldingKind }> = {
  SGD: { name: 'Moomoo', holding: 'stock' },
  INR: { name: 'Groww', holding: 'fund' },
  USD: { name: 'US stocks', holding: 'stock' },
};

export const HOLDING_TITLES: Record<HoldingKind, string> = { stock: 'Stocks', fund: 'Mutual fund', etf: 'ETF', bond: 'Bonds / FD', other: 'Other' };
/** Investment accounts made before the type existed have none. */
export const holdingTitle = (kind?: HoldingKind) => (kind ? HOLDING_TITLES[kind] : 'Investment');

/**
 * What an investment is worth now, or null if no value was ever entered. The value entered is as of
 * `valueAt`; money put in or taken out since then is added or taken off, so investing more doesn't
 * change the gain. Only a new value, for market moves, does.
 */
export function currentValue(account: Account, txns: Txn[], now = Date.now()): number | null {
  if (account.value === undefined) return null;
  const upTo = endOfDay(now);
  return account.value + balance(account, txns, upTo) - balance(account, txns, account.valueAt ?? upTo);
}

export interface Holding {
  account: Account;
  /** Money put in, less money taken out, plus any opening balance. */
  invested: number;
  value: number | null;
  gain: number | null;
}

export interface Market {
  currency: string;
  name: string;
  holdings: Holding[];
  invested: number;
  /** Holdings without a value are counted at what was invested in them. */
  value: number;
  gain: number;
  /** Whether any holding has a value, so `value` and `gain` mean something. */
  valued: boolean;
}

/** Investments grouped by currency and never mixed, with the main currency's market first. */
export function investments(state: State, now = Date.now()): Market[] {
  const upTo = endOfDay(now);
  const markets = new Map<string, Market>();
  for (const account of state.accounts) {
    if (account.kind !== 'investment' || account.archived) continue;
    const invested = balance(account, state.txns, upTo);
    const value = currentValue(account, state.txns, now);
    const market = markets.get(account.currency) ?? { currency: account.currency, name: marketName(account.currency), holdings: [], invested: 0, value: 0, gain: 0, valued: false };
    market.holdings.push({ account, invested, value, gain: value === null ? null : value - invested });
    market.invested += invested;
    market.value += value ?? invested;
    if (value !== null) market.valued = true;
    markets.set(account.currency, market);
  }
  for (const market of markets.values()) {
    market.gain = market.value - market.invested;
    market.holdings.sort((a, b) => b.invested - a.invested || a.account.name.localeCompare(b.account.name));
  }
  const base = state.settings.baseCurrency;
  return [...markets.values()].sort((a, b) => Number(b.currency === base) - Number(a.currency === base) || a.name.localeCompare(b.name));
}

/** The gain as a share of what was invested, or null when nothing is invested. */
export const gainPercent = (gain: number, invested: number) => (invested > 0 ? (gain / invested) * 100 : null);

const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '-' : '');
/** The word joiner stops a line breaking between the sign and the amount. */
export const signedMoney = (minor: number, code: string) => `${minor === 0 ? '' : `${sign(minor)}\u2060`}${format(Math.abs(minor), code)}`;

/** For example "+$1,000.00 (+10.0%)". */
export function gainLabel(gain: number, invested: number, code: string): string {
  const percent = gainPercent(gain, invested);
  return `${signedMoney(gain, code)}${percent === null ? '' : ` (${sign(gain)}${Math.abs(percent).toFixed(1)}%)`}`;
}

export interface Flow { putIn: number; takenOut: number }

/**
 * Money put into and taken out of investments between `period.start` (included) and `period.end`, by currency and
 * never mixed. Moving money between two investments puts nothing in and takes nothing out.
 */
export function investmentFlows(state: State, period: { start: number; end: number }): Map<string, Flow> {
  const accounts = new Map(state.accounts.map((a) => [a.id, a]));
  const flows = new Map<string, Flow>();
  const flow = (currency: string) => flows.get(currency) ?? flows.set(currency, { putIn: 0, takenOut: 0 }).get(currency)!;
  for (const t of state.txns) {
    if (t.kind !== 'transfer' || t.date < period.start || t.date >= period.end) continue;
    const from = accounts.get(t.accountId);
    const to = t.toAccountId ? accounts.get(t.toAccountId) : undefined;
    if (to?.kind === 'investment' && from?.kind !== 'investment') flow(to.currency).putIn += t.toAmount;
    if (from?.kind === 'investment' && to?.kind !== 'investment') flow(from.currency).takenOut += t.amount;
  }
  return flows;
}

export interface TypeShare { kind: HoldingKind | null; title: string; amount: number }

/** What a country's investments are worth, by type: stocks, mutual funds and so on. Largest first. */
export function byType(market: Market): TypeShare[] {
  const sums = new Map<HoldingKind | null, number>();
  for (const { account, invested, value } of market.holdings) sums.set(account.holding ?? null, (sums.get(account.holding ?? null) ?? 0) + (value ?? invested));
  return [...sums]
    .map(([kind, amount]) => ({ kind, title: holdingTitle(kind ?? undefined), amount }))
    .filter((share) => share.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.title.localeCompare(b.title));
}

/** What a country's SIPs put in each month, counting only those that can pay. */
export const monthlySip = (state: State, market: Market) =>
  market.holdings.reduce((sum, { account }) => sum + (account.sip && sipSource(state, account) ? account.sip.amount : 0), 0);

/** Currencies that may pay for each other's investments: people in Singapore buy US stocks with Singapore dollars. */
const LINKED = [['SGD', 'USD']];
const sameMarket = (a: string, b: string) => a === b || LINKED.some(([x, y]) => (a === x && b === y) || (a === y && b === x));

/**
 * Whether money may move between two accounts. An investment connects only to accounts in its own currency, so
 * Singapore stays with Singapore and India with India, except that Singapore dollars may pay for US stocks.
 * Other accounts are not limited by this.
 */
export const connects = (a?: Account, b?: Account) => !a || !b || (a.kind !== 'investment' && b.kind !== 'investment') || sameMarket(a.currency, b.currency);

/** The accounts a transfer out of `from` can go to. A destination already saved is kept, so older records still open. */
export const transferTargets = <T extends Account>(accounts: T[], from: Account | undefined, keep?: string | null): T[] =>
  accounts.filter((a) => a.id !== from?.id && (a.id === keep || connects(from, a)));
