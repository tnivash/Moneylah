import type { State } from './types.ts';

/** What is shared between phones. Settings, exchange rates and fetched prices stay on each device. */
export interface Records extends Pick<State, 'accounts' | 'categories' | 'txns' | 'budgets'> {}
export const COLLECTIONS = ['accounts', 'categories', 'txns', 'budgets'] as const;

export const recordsOf = (state: State): Records => ({ accounts: state.accounts, categories: state.categories, txns: state.txns, budgets: state.budgets });

type Item = { id: string };
const PRICE_FIELDS = new Set(['price', 'priceDay', 'fetchedAt']);

/** Same text whatever order the fields were written in; prices found online don't count as edits. */
function canonical(value: unknown, key = ''): string {
  if (PRICE_FIELDS.has(key)) return '';
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v)).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter((k) => (value as Record<string, unknown>)[k] !== undefined && !PRICE_FIELDS.has(k)).map((k) => `${k}:${canonical((value as Record<string, unknown>)[k], k)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** True when the two sets of records hold the same things. */
export const sameRecords = (a: Records, b: Records) => COLLECTIONS.every((name) => a[name].length === b[name].length && same(sortById(a[name] as Item[]), sortById(b[name] as Item[])));
const sortById = <T extends Item>(list: T[]) => [...list].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));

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
  const merged = Object.fromEntries(COLLECTIONS.map((name) => [name, mergeList<Item>(base?.[name], local[name], remote[name])])) as unknown as Records;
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

function withoutSip<T extends { sip?: unknown }>(account: T): T {
  const { sip: _sip, ...rest } = account;
  return rest as T;
}
