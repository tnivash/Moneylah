import { Platform, View } from 'react-native';
import { periodOf } from '../core/ledger';
import { widgetProps, type WidgetMain } from '../core/widgetData';
import { setPreferences, usePreferences } from '../data/preferences';
import { useStore } from '../data/store';
import { Card, Chips, Note, Row, Screen, Segmented } from '../ui/kit';
import { Toggle } from '../ui/Toggle';
import { periodTitle } from '../ui/periods';
import { WidgetPreview } from '../ui/WidgetPreview';

const MAIN: { value: WidgetMain; label: string }[] = [
  { value: 'balance', label: 'In hand' },
  { value: 'spent', label: 'Spent' },
  { value: 'left', label: 'Budget left' },
  { value: 'net', label: 'Net' },
];

/** Choices for the home screen and Lock Screen widgets. They stay on this device. */
export default function WidgetSettings() {
  const { state, update } = useStore();
  const { widget } = usePreferences();
  const now = Date.now();
  const period = periodOf('month', now, 1, state.settings.cycleDay);
  const preview = widgetProps(state, period, now, periodTitle(period), widget);
  const hasBudget = state.budgets.some((b) => b.categoryId === null);

  return (
    <Screen>
      <WidgetPreview props={preview} />
      <Card title="Main number">
        <Chips value={widget.main} onChange={(main) => setPreferences({ widget: { main } })} options={MAIN} />
      </Card>
      <Note>In hand is your cash, bank and savings today. Spent, Budget left and Net are for the current cycle.</Note>
      <Card title="Show">
        <Row title="Two more figures" subtitle="Smaller figures under the main number">
          <Toggle accessibilityLabel="Two more figures" value={widget.details} onValueChange={(details) => setPreferences({ widget: { details } })} />
        </Row>
        <Row title="Budget bar" subtitle={hasBudget ? 'How much of your All spending budget is used' : 'Set an All spending budget to see it'}>
          <Toggle accessibilityLabel="Budget bar" value={widget.budgetBar} onValueChange={(budgetBar) => setPreferences({ widget: { budgetBar } })} />
        </Row>
        <Row title="Hide amounts" subtitle="Shows •••• instead">
          <Toggle accessibilityLabel="Hide amounts" value={state.settings.hideWidgetAmounts} onValueChange={(on) => { update((s) => ({ ...s, settings: { ...s.settings, hideWidgetAmounts: on } })); }} />
        </Row>
      </Card>
      <Card title="Style">
        <View style={{ paddingVertical: 8 }}>
          <Segmented value={widget.style} onChange={(style) => setPreferences({ widget: { style } })} options={[{ value: 'green', label: 'Green' }, { value: 'auto', label: 'Light and dark' }]} />
        </View>
      </Card>
      <Note>
        {Platform.OS === 'ios'
          ? "To add the widget, touch and hold your Home Screen, tap Edit, then Add Widget, and search for Moneylah!. For the Lock Screen, touch and hold it, tap Customise, choose the Lock Screen and tap the space under the clock. Lock Screen widgets show your main number in the system's colours."
          : 'To add the widget, touch and hold an empty part of your Home screen, tap Widgets, and find Moneylah!. It updates when you use the app.'}
      </Note>
    </Screen>
  );
}
