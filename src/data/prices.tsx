import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { applyQuote, flowsSince, fundSearchUrl, needsHistory, parseMfSearch, parsePrice, parseStockSearch, priceRequest, stockSearchUrl, type Found } from '../core/prices';
import type { PriceSource, State } from '../core/types';
import { usePreferences } from './preferences';
import { useStore } from './store';

const TIMEOUT = 10_000;
/** Prices are looked up again after this long, when the app opens or comes forward. */
const STALE_AFTER = 5 * 60_000;
/** After a failed attempt, wait this long before trying that investment again. */
const RETRY_AFTER = 2 * 60_000;

type Update = (change: (state: State) => State) => boolean;

async function getJson(url: string): Promise<unknown> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT);
  try {
    const response = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' }, signal: abort.signal });
    if (response.status === 404) throw new Error('No price was found for that code.');
    if (!response.ok) throw new Error(`The price service answered ${response.status}.`);
    return await response.json();
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('The price service took too long to answer.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Looks up one price. Only the fund code or stock symbol is sent: never an amount, a name or anything about you.
 * `since` is when money last moved, if it did, so the prices of those days are fetched too.
 */
export async function findPrice(source: PriceSource, code: string, since: number | null, now = Date.now()): Promise<Found> {
  const request = priceRequest(source, code, since, now);
  const latest = await getJson(request.latest);
  return parsePrice(source, latest, request.earlier ? await getJson(request.earlier) : undefined);
}

/** Mutual funds in India whose names match the words typed. */
export async function searchFunds(query: string): Promise<{ code: string; name: string }[]> {
  return parseMfSearch(await getJson(fundSearchUrl(query))).slice(0, 12);
}

/** Stocks and ETFs whose names or symbols match the words typed. */
export async function searchStocks(query: string): Promise<{ code: string; name: string; exchange: string }[]> {
  return parseStockSearch(await getJson(stockSearchUrl(query))).slice(0, 10);
}

// What went wrong the last time, by investment. Kept in memory: a failed attempt doesn't need saving.
let errors: Record<string, string> = {};
const listeners = new Set<() => void>();
const setError = (id: string, message: string | null) => {
  const { [id]: _gone, ...rest } = errors;
  errors = message === null ? rest : { ...rest, [id]: message };
  listeners.forEach((listener) => listener());
};
export const usePriceErrors = () => useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => errors);

/** Prices one investment now and saves its new value. Throws if the price can't be found or fitted. */
async function refreshOne(state: State, id: string, update: Update, now: number): Promise<void> {
  const account = state.accounts.find((a) => a.id === id);
  const link = account?.link;
  if (!account || !link) return;
  const found = await findPrice(link.source, link.code, needsHistory(account, state.txns, now), now);
  update((s) => {
    const current = s.accounts.find((a) => a.id === id);
    // It may have been relinked or removed while the price was on its way.
    if (!current?.link || current.link.code !== link.code) return s;
    return { ...s, accounts: s.accounts.map((a) => (a.id === id ? applyQuote(current, s.txns, found, now) : a)) };
  });
}

/** Prices every linked investment, or just `ids`, one after another. Failures are noted and the rest carry on. */
export async function refreshPrices(state: State, update: Update, ids?: string[], now = Date.now()): Promise<{ updated: number; failed: number }> {
  const wanted = state.accounts.filter((a) => a.kind === 'investment' && !a.archived && a.link && (!ids || ids.includes(a.id)));
  let updated = 0;
  let failed = 0;
  for (const a of wanted) {
    try {
      await refreshOne(state, a.id, update, now);
      setError(a.id, null);
      updated++;
    } catch (error) {
      setError(a.id, error instanceof Error ? error.message : String(error));
      failed++;
    }
  }
  return { updated, failed };
}

/** Keeps linked investments priced by itself while the app is in use, when live prices are turned on. */
export function PriceSync() {
  const { state, update } = useStore();
  const { livePrices } = usePreferences();
  const [activations, setActivations] = useState(0);
  const running = useRef(false);
  const tried = useRef(new Map<string, number>());
  const counted = useRef(new Map<string, string>());

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setActivations((n) => n + 1); });
    // While the app stays open, look again every minute for prices that have gone stale.
    const timer = setInterval(() => { if (AppState.currentState === 'active') setActivations((n) => n + 1); }, 60_000);
    return () => { sub.remove(); clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (!livePrices || running.current) return;
    const now = Date.now();
    const linked = state.accounts.filter((a) => a.kind === 'investment' && !a.archived && a.link);
    // Money moved in or out, even dated earlier, changes the units held, so that investment is counted again now.
    const moved = (id: string, key: string) => { const before = counted.current.get(id); counted.current.set(id, key); return before !== undefined && before !== key; };
    const due = linked
      .filter((a) => {
        const changed = moved(a.id, JSON.stringify(flowsSince(a, state.txns, a.link!.unitsAt, now)));
        const stale = now - (a.link!.fetchedAt ?? 0) >= STALE_AFTER;
        // Only a failed attempt makes it wait before trying again.
        return (stale || changed) && (!errors[a.id] || now - (tried.current.get(a.id) ?? 0) >= RETRY_AFTER);
      })
      .map((a) => a.id);
    if (!due.length) return;
    running.current = true;
    for (const id of due) tried.current.set(id, now);
    void refreshPrices(state, update, due, now).finally(() => { running.current = false; });
  }, [livePrices, state, update, activations]);

  return null;
}
