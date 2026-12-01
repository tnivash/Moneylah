import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { widgetTimeline } from '../core/widgetData';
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
    try {
      MonthWidget.updateTimeline(widgetTimeline(state, Date.now(), periodTitle, widget));
    } catch (error) {
      console.warn('Widget update failed', error);
    }
  }, [state, widget, activations]);

  return null;
}
