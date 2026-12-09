import type { Account, Budget, Category, State, Txn } from './types.ts';
import { makeConverter, type Converter } from './money.ts';

export type PeriodUnit = 'week' | 'month' | 'year';
/** Half-open: start is included, end is not. */
export interface Period { unit: PeriodUnit; start: number; end: number; cycleDay: number }

/**
 * The period containing `date` in local time. Weeks start on `firstDay` (0 = Sunday).
 * Months start on `cycleDay`, or on the last day of months too short to have it.
 */
export function periodOf(unit: PeriodUnit, date: number, firstDay = 1, cycleDay = 1): Period {
  const d = new Date(date);
  const y = d.getFullYear();
  const m = d.getMonth();
  if (unit === 'year') return { unit, cycleDay, start: +new Date(y, 0, 1), end: +new Date(y + 1, 0, 1) };
  if (unit === 'month') {
    const month = d.getDate() < clampedDay(cycleDay, y, m).getDate() ? m - 1 : m;
    return { unit, cycleDay, start: +clampedDay(cycleDay, y, month), end: +clampedDay(cycleDay, y, month + 1) };
  }
  const first = d.getDate() - ((d.getDay() - firstDay + 7) % 7);
  return { unit, cycleDay, start: +new Date(y, m, first), end: +new Date(y, m, first + 7) };
}

export function shift(period: Period, count: number): Period {
  const d = new Date(period.start);
  const y = d.getFullYear();
  const m = d.getMonth();
  const next =
    period.unit === 'year' ? new Date(y + count, 0, 1)
    : period.unit === 'month' ? clampedDay(period.cycleDay, y, m + count)
    : new Date(y, m, d.getDate() + 7 * count);
  return periodOf(period.unit, +next, d.getDay(), period.cycleDay);
}

export const inPeriod = (p: Period) => (t: Txn) => t.date >= p.start && t.date < p.end;
export const byId = <T extends { id: string }>(items: T[]) => new Map(items.map((i) => [i.id, i]));
export const converterFor = (state: State) => makeConverter(state.settings.baseCurrency, state.rates);

export interface Totals {
  income: number;
  expense: number;
  /** Income and expenses left out of the figures for want of an exchange rate. */
  unconverted: number;
  /** Net money handed to people: lent minus what came back or was borrowed. */
  lent: number;
  /** Loans left out of `lent` for want of an exchange rate. */
  lentUnconverted: number;
}

export function totals(txns: Txn[], converter: Converter, accounts: Map<string, Account>): Totals {
  const out: Totals = { income: 0, expense: 0, unconverted: 0, lent: 0, lentUnconverted: 0 };
  for (const t of txns) {
    if (t.kind === 'transfer') {
      const toPerson = accounts.get(t.toAccountId ?? '')?.kind === 'person';
      if (toPerson === (accounts.get(t.accountId)?.kind === 'person')) continue;
      const moved = converter.valueOf(t, accounts);
      if (moved === null) out.lentUnconverted++;
      else out.lent += toPerson ? moved : -moved;
      continue;
    }
    const value = converter.valueOf(t, accounts);
    if (value === null) out.unconverted++;
    else out[t.kind] += value;
  }
  return out;
}

export function rootCategory(id: string | null, categories: Map<string, Category>): Category | undefined {
  let node = id ? categories.get(id) : undefined;
  const seen = new Set<string>();
  while (node?.parentId && !seen.has(node.id)) {
    seen.add(node.id);
    const parent = categories.get(node.parentId);
    if (!parent) break;
    node = parent;
  }
  return node;
}

/** A category's name with its emoji, for showing in the app. Exports use the plain name. */
export const withEmoji = (c: { name: string; emoji?: string }) => (c.emoji ? `${c.name} ${c.emoji}` : c.name);

/** One emoji: a flag, or a symbol with its skin tone, tags or joined parts. */
const EMOJI = /[\u{1F1E6}-\u{1F1FF}]{2}|\p{Extended_Pictographic}(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}]|[\u{E0020}-\u{E007F}]|\u200D\p{Extended_Pictographic}(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?)*/gu;
/** Keeps only the emoji typed last, so typing a new one replaces the old one and the label stays short. */
export const lastEmoji = (text: string) => {
  const found = text.match(EMOJI);
  return found ? found[found.length - 1] : '';
};

/** The full name with its parent, and each level's emoji, for showing in the app. */
export function categoryLabel(id: string | null, categories: Map<string, Category>): string {
  const node = id ? categories.get(id) : undefined;
  if (!node) return 'Uncategorised';
  const parent = node.parentId ? categories.get(node.parentId) : undefined;
  return parent ? `${withEmoji(parent)} › ${withEmoji(node)}` : withEmoji(node);
}

export function categoryName(id: string | null, categories: Map<string, Category>): string {
  const node = id ? categories.get(id) : undefined;
  if (!node) return 'Uncategorised';
  const parent = node.parentId ? categories.get(node.parentId) : undefined;
  return parent ? `${parent.name} › ${node.name}` : node.name;
}

export interface Slice { id: string; name: string; icon: string; amount: number }

/** Amounts per top-level category (subcategories roll up), or per exact category when `direct`. Largest first. */
export function breakdown(txns: Txn[], kind: 'expense' | 'income', converter: Converter, accounts: Map<string, Account>, categories: Map<string, Category>, direct = false): Slice[] {
  const sums = new Map<string, Slice>();
  for (const t of txns) {
    if (t.kind !== kind) continue;
    const value = converter.valueOf(t, accounts);
    if (value === null) continue;
    const node = direct ? categories.get(t.categoryId ?? '') : rootCategory(t.categoryId, categories);
    const id = node?.id ?? 'none';
    const slice = sums.get(id) ?? { id, name: node ? withEmoji(node) : 'Uncategorised', icon: node?.icon ?? 'help', amount: 0 };
    slice.amount += value;
    sums.set(id, slice);
  }
  return [...sums.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
}

/** The last millisecond of the local day containing `date`. */
export const endOfDay = (date: number) => new Date(date).setHours(23, 59, 59, 999);

/** Balance in the account's own currency, counting transactions up to and including `upTo`. */
export function balance(account: Account, txns: Txn[], upTo = Infinity): number {
  let total = account.opening;
  for (const t of txns) {
    if (t.date > upTo) continue;
    if (t.accountId === account.id) total += t.kind === 'income' ? t.amount : -t.amount;
    if (t.kind === 'transfer' && t.toAccountId === account.id) total += t.toAmount;
  }
  return total;
}

/** What each account held just before and just after every transaction, by transaction id then account id. */
export function runningBalances(state: State): Map<string, Map<string, [number, number]>> {
  const now = new Map(state.accounts.map((a) => [a.id, a.opening]));
  const out = new Map<string, Map<string, [number, number]>>();
  const ordered = state.txns.map((t, i) => ({ t, i })).sort((a, b) => a.t.date - b.t.date || a.i - b.i);
  for (const { t } of ordered) {
    const steps = new Map<string, [number, number]>();
    const move = (accountId: string | null, change: number) => {
      if (!accountId || !now.has(accountId)) return;
      const before = now.get(accountId)!;
      now.set(accountId, before + change);
      steps.set(accountId, [before, before + change]);
    };
    move(t.accountId, t.kind === 'income' ? t.amount : -t.amount);
    if (t.kind === 'transfer') move(t.toAccountId, t.toAmount);
    out.set(t.id, steps);
  }
  return out;
}

/** Money held in cash, bank and savings accounts at the end of the day containing `date`, in the base currency. */
export function cashInHand(state: State, converter: Converter, date: number): { amount: number; unconverted: number } {
  const upTo = endOfDay(date);
  let amount = 0;
  let unconverted = 0;
  for (const a of state.accounts) {
    if (a.archived || !a.includeInTotal || (a.kind !== 'cash' && a.kind !== 'bank' && a.kind !== 'savings')) continue;
    const value = converter.convert(balance(a, state.txns, upTo), a.currency);
    if (value === null) unconverted++;
    else amount += value;
  }
  return { amount, unconverted };
}

/** True when `id` is `ancestor` or sits underneath it. */
export function isWithin(id: string | null, ancestor: string, categories: Map<string, Category>): boolean {
  const seen = new Set<string>();
  while (id && !seen.has(id)) {
    if (id === ancestor) return true;
    seen.add(id);
    id = categories.get(id)?.parentId ?? null;
  }
  return false;
}

/** Spending against a budget in a period, in the budget's currency. */
export function spent(budget: Budget, txns: Txn[], period: Period, converter: Converter, accounts: Map<string, Account>, categories: Map<string, Category>): number | null {
  const matching = txns.filter(
    (t) => t.kind === 'expense' && inPeriod(period)(t) && (budget.categoryId === null || isWithin(t.categoryId, budget.categoryId, categories)),
  );
  return converter.convert(totals(matching, converter, accounts).expense, converter.base, budget.currency);
}

export interface CardStatement {
  /** Last millisecond covered by the most recently closed statement. */
  closeDate: number;
  nextCloseDate: number;
  dueDate: number;
  statementAmount: number;
  remaining: number;
  newCharges: number;
}

/** A day of a month, clamped so day 31 means the last day of shorter months. */
export function clampedDay(day: number, year: number, month: number): Date {
  const length = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(Math.max(day, 1), length));
}

/** `paidBy` counts payments dated up to then, which may be later than `now`. */
export function cardStatement(card: Account, txns: Txn[], now = Date.now(), paidBy = now): CardStatement {
  const today = new Date(now);
  const y = today.getFullYear();
  const m = today.getMonth();
  // The statement day belongs to the cycle, so it closes only once that day is over.
  const offset = clampedDay(card.statementDay, y, m) >= new Date(y, m, today.getDate()) ? -1 : 0;
  const close = clampedDay(card.statementDay, y, m + offset);
  const nextClose = clampedDay(card.statementDay, y, m + offset + 1);
  const closeEnd = +new Date(close.getFullYear(), close.getMonth(), close.getDate() + 1) - 1;
  let due = clampedDay(card.paymentDay, close.getFullYear(), close.getMonth());
  if (due <= close) due = clampedDay(card.paymentDay, close.getFullYear(), close.getMonth() + 1);

  const statementAmount = Math.max(0, -balance(card, txns, closeEnd));
  let paid = 0;
  let newCharges = 0;
  for (const t of txns) {
    if (t.date <= closeEnd) continue;
    if (t.date <= paidBy) {
      if (t.kind === 'transfer' && t.toAccountId === card.id) paid += t.toAmount;
      if (t.kind === 'income' && t.accountId === card.id) paid += t.amount;
    }
    if (t.date <= now && t.kind !== 'income' && t.accountId === card.id) newCharges += t.amount;
  }
  return { closeDate: closeEnd, nextCloseDate: +nextClose, dueDate: +due, statementAmount, remaining: Math.max(0, statementAmount - paid), newCharges };
}

const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
const addDays = (ms: number, count: number) => {
  const d = new Date(ms);
  return +new Date(d.getFullYear(), d.getMonth(), d.getDate() + count);
};
/** Whole days between two midnights; rounding absorbs daylight saving changes. */
const daysBetween = (from: number, to: number) => Math.round((to - from) / 86_400_000);

/** Length of a period, and how many of its days have started by `now`. */
export function periodDays(period: Period, now: number): { total: number; elapsed: number } {
  const total = daysBetween(period.start, period.end);
  return { total, elapsed: Math.min(Math.max(daysBetween(period.start, startOfDay(now)) + 1, 0), total) };
}

/** The period before `period`, cut off after the same number of days while `period` is still running. */
export function previousComparable(period: Period, now: number): Period {
  const previous = shift(period, -1);
  if (now < period.start || now >= period.end) return previous;
  return { ...previous, end: Math.min(addDays(previous.start, periodDays(period, now).elapsed), previous.end) };
}

export interface Forecast {
  /** Every expense recorded in the period, including any dated later in it. */
  spent: number;
  projected: number;
  /** Days still available to spend in, counting today. */
  daysLeft: number;
  /** Earlier periods the estimate is based on; 0 means the daily pace so far. */
  history: number;
}

/**
 * Estimates end-of-period spending, in the base currency, for the expenses `counts` selects.
 * What is still to come is the average of what followed this point in up to three earlier periods,
 * so rent and other once-a-period bills aren't multiplied. Without history, the daily pace is extended.
 */
export function forecast(txns: Txn[], counts: (t: Txn) => boolean, period: Period, now: number, converter: Converter, accounts: Map<string, Account>): Forecast {
  const matching = txns.filter((t) => t.kind === 'expense' && counts(t));
  const sum = (start: number, end: number) => totals(matching.filter((t) => t.date >= start && t.date < end), converter, accounts).expense;
  const { total, elapsed } = periodDays(period, now);
  const tomorrow = addDays(period.start, elapsed);
  const done = sum(period.start, tomorrow);
  const planned = sum(tomorrow, period.end);
  const left = total - elapsed;
  // Only periods that records cover from their first day.
  const since = txns.length ? startOfDay(txns.reduce((min, t) => Math.min(min, t.date), Infinity)) : Infinity;
  const earlier = [-1, -2, -3].map((n) => shift(period, n)).filter((p) => p.start >= since);
  let toCome = 0;
  if (left > 0 && earlier.length) toCome = earlier.reduce((a, p) => a + sum(addDays(p.start, elapsed), p.end), 0) / earlier.length;
  else if (left > 0 && elapsed > 0) toCome = (done / elapsed) * left;
  // Expenses already entered for later in the period are a floor for what is still to come.
  return { spent: done + planned, projected: done + Math.round(Math.max(toCome, planned)), daysLeft: elapsed > 0 ? left + 1 : total, history: earlier.length };
}
