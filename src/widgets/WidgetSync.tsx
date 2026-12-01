import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { periodOf, shift } from '../core/ledger';
import { widgetProps } from '../core/widgetData';
import { usePreferences } from '../data/preferences';
import { useStore } from '../data/store';
import { periodTitle } from '../ui/periods';
import MonthWidget from './MonthWidget';

/** Pushes the current cycle's summary to the widget whenever the data or the widget choices change. */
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
    const next = shift(month, 1);
    try {
      MonthWidget.updateTimeline([
        { date: new Date(now), props: widgetProps(state, month, now, periodTitle(month), widget) },
        // The new cycle starts on time even if the app isn't opened.
        { date: new Date(next.start), props: widgetProps(state, next, next.start, periodTitle(next), widget) },
      ]);
    } catch (error) {
      console.warn('Widget update failed', error);
    }
  }, [state, widget, activations]);

  return null;
}
