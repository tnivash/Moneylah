import type { State } from './types.ts';
import { localDay } from './csv.ts';
import { cardStatement, endOfDay } from './ledger.ts';
import { dueReminders, REMIND_HOUR, REMINDER_LIMIT, type Reminder } from './loans.ts';
import { format } from './money.ts';

/**
 * A notification at 9 am on the due date of each card statement with money still to pay: the last
 * one closed, and the next one as far as it is recorded. Payments dated up to the due date count.
 */
export function cardReminders(state: State, discreet: boolean, now = Date.now()): Reminder[] {
  const out: Reminder[] = [];
  for (const card of state.accounts) {
    if (card.kind !== 'card' || card.archived) continue;
    const close = new Date(cardStatement(card, state.txns, now).nextCloseDate);
    const afterNextClose = +new Date(close.getFullYear(), close.getMonth(), close.getDate() + 1);
    for (const asOf of [now, afterNextClose]) {
      const { dueDate } = cardStatement(card, state.txns, asOf);
      const at = new Date(dueDate).setHours(REMIND_HOUR, 0, 0, 0);
      if (at <= now) continue;
      const { remaining } = cardStatement(card, state.txns, asOf, endOfDay(dueDate));
      if (remaining <= 0) continue;
      out.push({
        id: `card.${card.id}.${localDay(dueDate)}`,
        at,
        title: discreet ? 'A payment is due today' : 'Card payment due',
        body: discreet ? 'Open Moneylah! for the details.' : `Pay ${format(remaining, card.currency)} for ${card.name} today.`,
      });
    }
  }
  return out;
}

/** Every notification to schedule, soonest first. */
export const allReminders = (state: State, { discreet, cards }: { discreet: boolean; cards: boolean }, now = Date.now()): Reminder[] =>
  [...dueReminders(state, discreet, now), ...(cards ? cardReminders(state, discreet, now) : [])].sort((a, b) => a.at - b.at).slice(0, REMINDER_LIMIT);
