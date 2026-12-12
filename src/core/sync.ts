import type { State } from './types.ts';
import { addBillCategories } from './billCategories.ts';
import { initialState } from './seed.ts';

/** What is shared between phones. Settings, exchange rates and fetched prices stay on each device. */
export interface Records extends Pick<State, 'accounts' | 'categories' | 'txns' | 'budgets'> {}
export const COLLECTIONS = ['accounts', 'categories', 'txns', 'budgets'] as const;

export const recordsOf = (state: State): Records => ({ accounts: state.accounts, categories: state.categories, txns: state.txns, budgets: state.budgets });

type Item = { id: string };
/** Worked out from prices found online, on each device by itself. */
const PRICE_FIELDS = new Set(['price', 'priceDay', 'fetchedAt', 'held']);
/** On an investment with a live price, its value is worked out from the price too. */
const PRICED_FIELDS = new Set(['value', 'valueAt']);

/** Same text whatever order the fields were written in; prices found online don't count as edits. */
function canonical(value: unknown, key = ''): string {
  if (PRICE_FIELDS.has(key)) return '';
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v)).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const priced = record.link !== undefined && record.link !== null;
    const keys = Object.keys(record).sort().filter((k) => record[k] !== undefined && !PRICE_FIELDS.has(k) && !(priced && PRICED_FIELDS.has(k)));
    return `{${keys.map((k) => `${k}:${canonical(record[k], k)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** True when the two sets of records hold the same things. */
export const sameRecords = (a: Records, b: Records) => COLLECTIONS.every((name) => a[name].length === b[name].length && same(sortById(a[name] as Item[]), sortById(b[name] as Item[])));
const sortById = <T extends Item>(list: T[]) => [...list].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));

/** The accounts and categories every new install starts with, on every device, with the same ids everywhere. */
const CORE = new Set(recordsOfIds(initialState('XXX')));
function recordsOfIds(state: State) { return [...state.accounts, ...state.categories].map((item) => item.id); }

/** Built-in records as a new install has them, whatever its currency, including categories some devices add later. Category order isn't compared: it depends on when they were added. */
const SEED = (() => {
  const fresh = addBillCategories(initialState('XXX'));
  return new Map<string, string>([
    ...fresh.accounts.map((a) => [a.id, canonical({ ...a, currency: '' })] as const),
    ...fresh.categories.map((c) => [c.id, canonical({ ...c, order: 0 })] as const),
  ]);
})();
/** Still exactly as a new install made it: nobody has used or changed it. */
const untouched = (item: Item) => {
  const seed = SEED.get(item.id);
  if (seed === undefined) return false;
  const record = item as Item & { currency?: string; order?: number };
  return canonical({ ...record, ...('currency' in record ? { currency: '' } : {}), ...('order' in record ? { order: 0 } : {}) }) === seed;
};

/**
 * A device joining for the first time has nothing agreed with the shared copy yet, and either side may be a fresh install,
 * whichever reached Google first. Where both have the same built-in record, one still as a new install made it loses to
 * one that was changed, then one this side's records use wins, then the side with more transactions. A built-in record
 * every device starts with, found on one side only, was deleted on the other, unless it was changed or is in use. Others,
 * such as the bill categories Android doesn't add, are kept. Everything else is joined, with
 * the shared copy winning a clash.
 */
function join<T extends Item>(local: T[], remote: T[], sides: Sides): T[] {
  const l = new Map(local.map((item) => [item.id, item]));
  const r = new Map(remote.map((item) => [item.id, item]));
  const pick = (mine: T, theirs: T): T => {
    if (same(mine, theirs) || !SEED.has(mine.id)) return theirs;
    const [m, t] = [untouched(mine), untouched(theirs)];
    if (m !== t) return m ? theirs : mine;
    const [mu, tu] = [sides.localUsed.has(mine.id), sides.remoteUsed.has(mine.id)];
    if (mu !== tu) return mu ? mine : theirs;
    return sides.localRicher ? mine : theirs;
  };
  const keep = (item: T, used: Set<string>) => !CORE.has(item.id) || !untouched(item) || used.has(item.id);
  return [
    ...remote.flatMap((theirs) => { const mine = l.get(theirs.id); return mine ? [pick(mine, theirs)] : keep(theirs, sides.remoteUsed) ? [theirs] : []; }),
    ...local.filter((mine) => !r.has(mine.id) && keep(mine, sides.localUsed)),
  ];
}
interface Sides { localUsed: Set<string>; remoteUsed: Set<string>; localRicher: boolean }

function mergeList<T extends Item>(base: T[] | undefined, local: T[], remote: T[]): T[] {
  const b = new Map((base ?? []).map((item) => [item.id, item]));
  const r = new Map(remote.map((item) => [item.id, item]));
  const out: T[] = [];
  const seen = new Set<string>();
  for (const l of local) {
    seen.add(l.id);
    const theirs = r.get(l.id);
    const was = b.get(l.id);
    if (theirs && was && same(l, was) && !same(theirs, was)) out.push(theirs); // only they changed it
    else if (!theirs && was && same(l, was)) continue; // they deleted it and it wasn't changed here
    else out.push(l); // changed here, new here, or changed on both (this phone wins)
  }
  for (const theirs of remote) {
    if (seen.has(theirs.id)) continue;
    const was = b.get(theirs.id);
    if (was && same(theirs, was)) continue; // deleted here, not changed there
    out.push(theirs); // new there, or changed there after being deleted here
  }
  return out;
}

/**
 * Joins this phone's records with another phone's, given what both held when they last agreed.
 * Nothing is deleted unless one side deleted it and the other left it alone. Records that end up
 * pointing at something deleted are tidied so the result always opens.
 */
export function mergeRecords(base: Records | null, local: Records, remote: Records): Records {
  const sides: Sides = { localUsed: usedIds(local), remoteUsed: usedIds(remote), localRicher: local.txns.length > remote.txns.length };
  const merged = Object.fromEntries(COLLECTIONS.map((name) => [name, base ? mergeList<Item>(base[name], local[name], remote[name]) : join<Item>(local[name], remote[name], sides)])) as unknown as Records;
  const accounts = new Set(merged.accounts.map((a) => a.id));
  const categoryIds = new Set(merged.categories.map((c) => c.id));
  const fixed: Records = {
    accounts: merged.accounts.map((a) => (a.sip && !accounts.has(a.sip.from) ? withoutSip(a) : a)),
    categories: merged.categories.map((c) => (c.parentId && !categoryIds.has(c.parentId) ? { ...c, parentId: null } : c)),
    txns: merged.txns.filter((t) => accounts.has(t.accountId) && (!t.toAccountId || accounts.has(t.toAccountId))).map((t) => (t.categoryId && !categoryIds.has(t.categoryId) ? { ...t, categoryId: null } : t)),
    budgets: merged.budgets.filter((b) => !b.categoryId || categoryIds.has(b.categoryId)),
  };
  // Cycles can't come from tidying one missing parent, but two phones could each move a category under the other.
  const parent = new Map(fixed.categories.map((c) => [c.id, c.parentId]));
  fixed.categories = fixed.categories.map((c) => {
    const seen = new Set([c.id]);
    for (let next = c.parentId; next; next = parent.get(next) ?? null) {
      if (seen.has(next)) return { ...c, parentId: null };
      seen.add(next);
    }
    return c;
  });
  return fixed;
}

/** Accounts and categories this device's own transactions, budgets and plans use, with every parent of a used category. */
function usedIds(records: Records): Set<string> {
  const used = new Set<string>();
  for (const t of records.txns) for (const id of [t.accountId, t.toAccountId, t.categoryId]) if (id) used.add(id);
  for (const b of records.budgets) if (b.categoryId) used.add(b.categoryId);
  for (const a of records.accounts) if (a.sip) used.add(a.sip.from);
  const parent = new Map(records.categories.map((c) => [c.id, c.parentId]));
  for (const id of [...used]) for (let p = parent.get(id); p && !used.has(p); p = parent.get(p)) used.add(p);
  return used;
}

function withoutSip<T extends { sip?: unknown }>(account: T): T {
  const { sip: _sip, ...rest } = account;
  return rest as T;
}
