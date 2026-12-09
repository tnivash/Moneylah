import type { Account, Sip, State, Txn } from './types.ts';
import { localDay } from './csv.ts';
import { clampedDay, converterFor } from './ledger.ts';

/** Instalments are recorded at this hour, as a bank would take them in the morning. */
export const SIP_HOUR = 9;
/** A hundred years of months: the loop always ends. */
const MONTHS = 1200;

/** 1 as "1st", 22 as "22nd". */
export const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

/** The instalment dates of `sip` between its start and `now`, soonest first, that haven't been recorded yet. */
export function sipDue(sip: Sip, now = Date.now()): number[] {
  const out: number[] = [];
  const start = new Date(sip.since);
  for (let i = 0; i < MONTHS; i++) {
    const at = +new Date(clampedDay(sip.day, start.getFullYear(), start.getMonth() + i).setHours(SIP_HOUR, 0, 0, 0));
    if (at > now) break;
    if (at >= sip.since && at > sip.through) out.push(at);
  }
  return out;
}

/** The next instalment after `now`, or null. */
export function nextSip(sip: Sip, now = Date.now()): number | null {
  const start = new Date(sip.since);
  for (let i = 0; i < MONTHS; i++) {
    const at = +new Date(clampedDay(sip.day, start.getFullYear(), start.getMonth() + i).setHours(SIP_HOUR, 0, 0, 0));
    if (at > now && at >= sip.since) return at;
  }
  return null;
}

/** The account a SIP is paid from, if it can still pay: it must exist, be open and use the investment's currency. */
export function sipSource(state: State, account: Account): Account | null {
  const from = account.sip ? state.accounts.find((a) => a.id === account.sip!.from) : undefined;
  return from && !from.archived && from.kind !== 'person' && from.kind !== 'investment' && from.currency === account.currency ? from : null;
}

/**
 * Records every SIP instalment that has fallen due, as a transfer from the paying account into the investment.
 * Each is recorded once: the plan remembers the last one, so an instalment deleted later stays deleted, and
 * running this again changes nothing. A SIP whose paying account can't pay waits until it can.
 * Returns the same state when there is nothing to record.
 */
export function runSips(state: State, now = Date.now()): State {
  const converter = converterFor(state);
  const have = new Set(state.txns.map((t) => t.id));
  const added: Txn[] = [];
  const accounts = state.accounts.map((account) => {
    const plan = account.sip;
    if (account.kind !== 'investment' || account.archived || !plan) return account;
    const from = sipSource(state, account);
    const due = from ? sipDue(plan, now) : [];
    if (!from || !due.length) return account;
    for (const at of due) {
      const id = `sip.${account.id}.${localDay(at)}`;
      if (have.has(id)) continue;
      const value = converter.convert(plan.amount, account.currency);
      added.push({
        id, kind: 'transfer', date: at, amount: plan.amount, toAmount: plan.amount,
        // Without a rate the value isn't known yet, so it is worked out once a rate is added.
        baseAmount: value ?? plan.amount, baseCurrency: value === null ? account.currency : converter.base,
        note: 'SIP', accountId: from.id, toAccountId: account.id, categoryId: null,
      });
    }
    return { ...account, sip: { ...plan, through: due[due.length - 1] } };
  });
  return accounts.some((a, i) => a !== state.accounts[i]) ? { ...state, accounts, txns: [...state.txns, ...added] } : state;
}
