import { useEffect, useState } from 'react';
import { Alert, AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import { allReminders } from '../core/reminders';
import { usePreferences } from './preferences';
import { useStore } from './store';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/** Asks for permission the first time something with a due date is saved. */
export async function allowReminders() {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return;
  const asked = current.canAskAgain ? await Notifications.requestPermissionsAsync() : current;
  if (!asked.granted) Alert.alert('Reminders are off', 'To be notified on due dates, allow notifications for Moneylah! in iPhone Settings.');
}

/** Whether notifications are not allowed, checked again whenever the app comes forward. */
export function useRemindersBlocked() {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const check = () => void Notifications.getPermissionsAsync().then((p) => setBlocked(!p.granted), () => {});
    check();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
    return () => sub.remove();
  }, []);
  return blocked;
}

/** Runs one change at a time, so a slow earlier pass can't undo a later one. */
let queue: Promise<unknown> = Promise.resolve();

/** Keeps the scheduled notifications matching the open loans and unpaid card statements. */
export function ReminderSync() {
  const { state } = useStore();
  const { cardReminders } = usePreferences();
  const [activations, setActivations] = useState(0);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setActivations((n) => n + 1); });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const discreet = state.settings.lockEnabled || state.settings.hideWidgetAmounts;
    const wanted = allReminders(state, { discreet, cards: cardReminders });
    queue = queue.then(async () => {
      await Notifications.cancelAllScheduledNotificationsAsync();
      if (!(await Notifications.getPermissionsAsync()).granted) return;
      for (const r of wanted) {
        await Notifications.scheduleNotificationAsync({
          identifier: r.id,
          content: { title: r.title, body: r.body },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at },
        });
      }
    }).catch((error: unknown) => console.log('Reminder update failed', error));
  }, [state, activations, cardReminders]);

  return null;
}
