import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { periodOf } from '../core/ledger';
import { widgetProps } from '../core/widgetData';
import { usePreferences } from '../data/preferences';
import { useStore } from '../data/store';
import { periodTitle } from '../ui/periods';
import MonthWidget from './MonthWidget';

/** Android widgets have no timeline, so a new cycle appears when the app is next opened. */
export function WidgetSync() {
  const { state } = useStore();
  const { widget } = usePreferences();
  const [activations, setActivations] = useState(0);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setActivations((n) => n + 1); });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const now = Date.now();
    const month = periodOf('month', now, 1, state.settings.cycleDay);
    try {
      MonthWidget.updateSnapshot(widgetProps(state, month, now, periodTitle(month), widget));
    } catch (error) {
      console.warn('Widget update failed', error);
    }
  }, [state, widget, activations]);

  return null;
}
