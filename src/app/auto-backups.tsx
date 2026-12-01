import { useCallback, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { fromBackup } from '../core/backup';
import { otherCurrencies, toSingleCurrency } from '../core/singleCurrency';
import { listSnapshots, saveSnapshot, type Snapshot } from '../data/autoBackup';
import { addExtraCategories } from '../data/extraCategories';
import { multiCurrency } from '../data/features';
import { formatDateTime, setPreferences, usePreferences } from '../data/preferences';
import { useStore } from '../data/store';
import { Card, confirm, Note, Row, Screen } from '../ui/kit';
import { Toggle } from '../ui/Toggle';

const REASON = { daily: 'Daily backup', 'before-clear': 'Saved before clearing all data', 'before-restore': 'Saved before restoring a backup' } as const;
const report = (title: string) => (error: unknown) => Alert.alert(title, error instanceof Error ? error.message : String(error));

/** The copies saved on this device: restore one, or share it to keep it elsewhere. */
export default function AutoBackups() {
  const { state, update } = useStore();
  const { autoBackup } = usePreferences();
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const refresh = useCallback(() => {
    try {
      setSnapshots(listSnapshots());
    } catch (error) {
      report('Could not read the backups')(error);
    }
  }, []);
  useFocusEffect(refresh);

  const restore = async (snapshot: Snapshot) => {
    const backup = fromBackup(await snapshot.file.text());
    const restored = multiCurrency ? backup : toSingleCurrency(backup);
    if (!restored) throw new Error(`This backup uses more than one currency (${[...new Set([backup.settings.baseCurrency, ...otherCurrencies(backup)])].join(', ')}). This app uses only one, so it can't restore it.`);
    confirm('Restore this backup?', `It holds ${restored.txns.length} transactions from ${formatDateTime(snapshot.at)}. Everything currently in the app will be replaced; a copy of it is saved first.`, 'Restore', () => {
      void (async () => {
        await saveSnapshot(state, 'before-restore');
        // The app lock and backup date stay as they are on this device.
        if (update((s) => addExtraCategories({ ...restored, settings: { ...restored.settings, lockEnabled: s.settings.lockEnabled, lastBackup: s.settings.lastBackup } }))) Alert.alert('Backup restored');
        refresh();
      })().catch(report('Nothing was restored, because a copy of the current data could not be saved first'));
    });
  };

  const open = (snapshot: Snapshot) =>
    Alert.alert(formatDateTime(snapshot.at), REASON[snapshot.reason], [
      { text: 'Restore', style: 'destructive', onPress: () => void restore(snapshot).catch(report('Restore failed')) },
      { text: 'Share', onPress: () => void Sharing.shareAsync(snapshot.file.uri, { mimeType: 'application/json', UTI: 'public.json' }).catch(report('Could not share')) },
      { text: 'Cancel', style: 'cancel' },
    ]);

  const toggle = (on: boolean) => {
    setPreferences({ autoBackup: on });
    // Turning it on saves today's copy straight away.
    if (on) saveSnapshot(state, 'daily').then(refresh, report('Automatic backup failed'));
  };

  return (
    <Screen>
      <Card>
        <Row icon="time" title="Back up automatically" subtitle="Once a day, when you open the app">
          <Toggle accessibilityLabel="Back up automatically" value={autoBackup} onValueChange={toggle} />
        </Row>
      </Card>
      <Card title={Platform.OS === 'ios' ? 'Saved on this iPhone' : 'Saved on this phone'}>
        {snapshots.map((s) => (
          <Row key={s.file.name} icon={s.reason === 'daily' ? 'calendar' : 'shield-checkmark'} title={formatDateTime(s.at)} subtitle={REASON[s.reason]} onPress={() => open(s)} />
        ))}
        {snapshots.length === 0 ? <Row title="No backups yet" subtitle={autoBackup ? 'The first one is saved once you have a transaction' : 'Turn on automatic backups to start'} /> : null}
      </Card>
      <Note>
        {Platform.OS === 'ios'
          ? "The last 10 backups are kept, including copies saved before you clear all data or restore a backup. They are part of your iPhone's own iCloud backup, but are removed if you delete the app, so use Share or Back up to iCloud Drive to keep a copy elsewhere."
          : 'The last 10 backups are kept, including copies saved before you clear all data or restore a backup. They stay on this phone only and are removed if you uninstall the app, so use Share or Back up to a folder to keep a copy elsewhere.'}
      </Note>
    </Screen>
  );
}
