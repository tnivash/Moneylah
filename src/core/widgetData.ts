import type { State } from './types.ts';
import { byId, cashInHand, converterFor, inPeriod, periodOf, shift, spent, totals, type Period } from './ledger.ts';
import { format } from './money.ts';

/** The big number: money in hand, spent this cycle, budget left, or income minus spending. */
export type WidgetMain = 'balance' | 'spent' | 'left' | 'net';
/** A green card, or light and dark following the phone. */
export type WidgetStyle = 'green' | 'auto';

export interface WidgetChoices {
  main: WidgetMain;
  /** Two smaller figures under the main one. */
  details: boolean;
  budgetBar: boolean;
  style: WidgetStyle;
}

export const DEFAULT_WIDGET: WidgetChoices = { main: 'balance', details: true, budgetBar: true, style: 'green' };

export type Tone = 'plain' | 'good' | 'bad';

/** Flat, so both widget runtimes can read it. An empty label means "not shown". */
export interface WidgetProps {
  title: string;
  label: string;
  value: string;
  tone: Tone;
  aLabel: string;
  aValue: string;
  aTone: Tone;
  bLabel: string;
  bValue: string;
  bTone: Tone;
  /** Share of the overall budget used, or -1 when not shown. */
  budget: number;
  budgetText: string;
  style: WidgetStyle;
}

const HIDDEN = '••••';

/** What the widget shows for `period`, with balances as of the end of the day containing `date`. */
export function widgetProps(state: State, period: Period, date: number, title: string, choices: WidgetChoices): WidgetProps {
  const converter = converterFor(state);
  const accounts = byId(state.accounts);
  const categories = byId(state.categories);
  const hide = state.settings.hideWidgetAmounts;
  const money = (value: number, code = converter.base) => (hide ? HIDDEN : format(value, code));
  const sum = totals(state.txns.filter(inPeriod(period)), converter, accounts);
  const cash = cashInHand(state, converter, date);
  const overall = state.budgets.find((b) => b.categoryId === null);
  const used = overall ? spent(overall, state.txns, period, converter, accounts, categories) : null;
  const net = sum.income - sum.expense;

  type Figure = { label: string; value: string; tone: Tone };
  const left = (): Figure => {
    if (!overall) return { label: 'Budget left', value: 'No budget', tone: 'plain' };
    if (used === null) return { label: 'Budget left', value: 'Rate missing', tone: 'plain' };
    if (hide) return { label: 'Budget left', value: HIDDEN, tone: 'plain' };
    const rest = overall.amount - used;
    return rest < 0 ? { label: 'Over budget', value: money(-rest, overall.currency), tone: 'bad' } : { label: 'Budget left', value: money(rest, overall.currency), tone: 'good' };
  };
  const figures: Record<WidgetMain | 'income', Figure> = {
    // A partial total would mislead.
    balance: { label: 'In hand', value: cash.unconverted ? 'Rate missing' : money(cash.amount), tone: !hide && cash.amount < 0 ? 'bad' : 'plain' },
    spent: { label: 'Spent', value: money(sum.expense), tone: 'bad' },
    income: { label: 'Income', value: money(sum.income), tone: 'good' },
    left: left(),
    net: { label: 'Net', value: money(net), tone: hide ? 'plain' : net < 0 ? 'bad' : 'good' },
  };

  const main = figures[choices.main];
  const [a, b] = choices.details ? (['balance', 'spent', 'income'] as const).filter((key) => key !== choices.main).slice(0, 2).map((key) => figures[key]) : [];
  const showBudget = choices.budgetBar && !hide && !!overall && used !== null && overall.amount > 0;
  const fraction = showBudget ? used! / overall!.amount : -1;
  const budgetText = !showBudget ? ''
    : used! > overall!.amount ? `${format(used! - overall!.amount, overall!.currency)} over budget`
    : `${Math.round(fraction * 100)}% of ${format(overall!.amount, overall!.currency)}`;

  return {
    title,
    label: main.label, value: main.value, tone: main.tone,
    aLabel: a?.label ?? '', aValue: a?.value ?? '', aTone: a?.tone ?? 'plain',
    bLabel: b?.label ?? '', bValue: b?.value ?? '', bTone: b?.tone ?? 'plain',
    budget: fraction, budgetText,
    style: choices.style,
  };
}

/** Enough for weeks of dated entries; the app replaces the list each time it is opened. */
const MAX_ENTRIES = 30;

/**
 * What the widget shows now, and from each later moment when it changes without the app being
 * opened: a new cycle starting, or the day of a transaction dated ahead.
 */
export function widgetTimeline(state: State, now: number, title: (period: Period) => string, choices: WidgetChoices): { date: Date; props: WidgetProps }[] {
  const cycle = (date: number) => periodOf('month', date, 1, state.settings.cycleDay);
  const days = state.txns.map((t) => new Date(t.date).setHours(0, 0, 0, 0)).filter((day) => day > now);
  const last = days.reduce((a, b) => Math.max(a, b), now);
  const starts: number[] = [];
  let period = cycle(now);
  do {
    period = shift(period, 1);
    starts.push(period.start);
  } while (period.start < last && starts.length < MAX_ENTRIES);
  const later = [...new Set([...days, ...starts])].sort((a, b) => a - b);
  return [now, ...later].slice(0, MAX_ENTRIES).map((date) => {
    const current = cycle(date);
    return { date: new Date(date), props: widgetProps(state, current, date, title(current), choices) };
  });
}
