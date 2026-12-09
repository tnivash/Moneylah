import { useEffect, useRef, useState } from 'react';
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
  // What was last sent, and for which opening of the app. iOS limits how often a widget may reload, so an
  // unchanged picture is not sent again: the price updates that arrive all day change nothing the widget shows.
  const sent = useRef({ key: '', activation: -1 });

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setActivations((n) => n + 1); });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    try {
      const now = Date.now();
      const timeline = widgetTimeline(state, now, periodTitle, widget);
      // The first entry is "now", which always differs, so only what it shows is compared.
      const key = JSON.stringify(timeline.map((entry, i) => [i === 0 ? 0 : entry.date.getTime(), entry.props]));
      if (key === sent.current.key && activations === sent.current.activation) return;
      sent.current = { key, activation: activations };
      MonthWidget.updateTimeline(timeline);
    } catch (error) {
      console.warn('Widget update failed', error);
    }
  }, [state, widget, activations]);

  return null;
}
