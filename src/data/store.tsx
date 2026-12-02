import { createContext, use, useCallback, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Alert } from 'react-native';
import { getLocales } from 'expo-localization';
import type { State } from '../core/types';
import { demoState, initialState } from '../core/seed';
import { addBillCategories } from '../core/billCategories';
import { byId, converterFor, runningBalances } from '../core/ledger';
import { loadState, replaceDatabase, saveState } from './db';

function firstState(): State {
  const stored = loadState();
  const currency = getLocales()[0]?.currencyCode ?? 'USD';
  const loaded = stored ?? (__DEV__ && process.env.EXPO_PUBLIC_DEMO === '1' ? demoState(currency) : initialState(currency));
  const state = addBillCategories(loaded);
  if (state !== stored) saveState(stored, state);
  return state;
}

type Loaded = { state: State } | { error: unknown };
function load(): Loaded {
  try {
    return { state: firstState() };
  } catch (error) {
    console.warn('Could not open the records', error);
    return { error };
  }
}

type Update = (change: (state: State) => State) => boolean;
const Context = createContext<{ state: State; update: Update } | null>(null);

export interface RecoveryProps {
  error: unknown;
  retry: () => void;
  /** Starts a new database holding `state`, keeping the damaged one aside. */
  replace: (state: State) => void;
}

/** Shows `recovery` instead of the app when the saved records can't be opened. */
export function StoreProvider({ children, recovery: Recovery }: { children: ReactNode; recovery: ComponentType<RecoveryProps> }) {
  const [loaded, setLoaded] = useState(load);
  if ('state' in loaded) return <Store initial={loaded.state}>{children}</Store>;
  return (
    <Recovery
      error={loaded.error}
      retry={() => setLoaded(load())}
      replace={(state) => { replaceDatabase(state); setLoaded(load()); }}
    />
  );
}

function Store({ initial, children }: { initial: State; children: ReactNode }) {
  const [state, setState] = useState(initial);
  const current = useRef(state);
  /** Saves first, so the screen never shows data that isn't on disk. */
  const update = useCallback<Update>((change) => {
    const next = change(current.current);
    if (next === current.current) return true;
    try {
      saveState(current.current, next);
    } catch (error) {
      Alert.alert('Could not save', error instanceof Error ? error.message : String(error));
      return false;
    }
    current.current = next;
    setState(next);
    return true;
  }, []);
  const value = useMemo(() => ({ state, update }), [state, update]);
  return <Context value={value}>{children}</Context>;
}

export function useStore() {
  const store = use(Context);
  if (!store) throw new Error('useStore needs StoreProvider');
  return store;
}

/** State plus the lookups most screens need. */
export function useLedger() {
  const { state, update } = useStore();
  const lookups = useMemo(
    () => ({ accounts: byId(state.accounts), categories: byId(state.categories), converter: converterFor(state), steps: runningBalances(state) }),
    [state],
  );
  return { state, update, ...lookups };
}
