import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { runSips } from '../core/sip';
import { useStore } from './store';

/** Records SIP instalments as they fall due: when the app opens or comes forward, and when a plan is saved. */
export function SipSync() {
  const { state, update } = useStore();
  const [activations, setActivations] = useState(0);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setActivations((n) => n + 1); });
    return () => sub.remove();
  }, []);

  // Nothing due leaves the records as they are, so this doesn't loop.
  useEffect(() => {
    update((s) => runSips(s));
  }, [state.accounts, activations, update]);

  return null;
}
