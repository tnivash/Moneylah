import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { getLocales } from 'expo-localization';
import * as Sharing from 'expo-sharing';
import * as SplashScreen from 'expo-splash-screen';
import { fromBackup } from '../core/backup';
import { initialState } from '../core/seed';
import type { State } from '../core/types';
import { listSnapshots, type Snapshot } from '../data/autoBackup';
import { currentDatabaseFile } from '../data/db';
import { formatDateTime } from '../data/preferences';
import { setSheetsConfig } from '../data/sheets';
import type { RecoveryProps } from '../data/store';
import { authenticate, canLock } from './LockGate';
import { Button, Card, confirm, Note, Row, Screen, T } from './kit';
import { pickBackup } from './pickBackup';

const report = (title: string) => (error: unknown) => Alert.alert(title, error instanceof Error ? error.message : String(error));

/** The app lock setting may be unreadable, so anything that shows or replaces records asks for the owner. */
const owner = async () => !(await canLock()) || (await authenticate());

function savedSnapshots(): Snapshot[] {
  try {
    return listSnapshots();
  } catch {
    return [];
  }
}

/** Shown instead of the app when the saved records can't be opened. */
export function Recovery({ error, retry, replace }: RecoveryProps) {
  const [snapshots] = useState(savedSnapshots);
  useEffect(() => void SplashScreen.hideAsync(), []);

  const offer = (restored: State) =>
    confirm('Restore this backup?', `It holds ${restored.txns.length} transactions. The records that couldn't be opened are kept aside on this iPhone.`, 'Restore', () => {
      try {
        replace(restored);
      } catch (failure) {
        report('Restore failed')(failure);
      }
    });

  const restoreSnapshot = async (snapshot: Snapshot) => {
    if (await owner()) offer(fromBackup(await snapshot.file.text()));
  };
  const restoreFile = async () => {
    if (!(await owner())) return;
    const restored = await pickBackup();
    if (restored) offer(restored);
  };
  const share = async (uri: string) => {
    if (await owner()) await Sharing.shareAsync(uri);
  };

  const open = (snapshot: Snapshot) =>
    Alert.alert(formatDateTime(snapshot.at), undefined, [
      { text: 'Restore', onPress: () => void restoreSnapshot(snapshot).catch(report('Restore failed')) },
      { text: 'Share', onPress: () => void share(snapshot.file.uri).catch(report('Could not share')) },
      { text: 'Cancel', style: 'cancel' },
    ]);

  const startFresh = async () => {
    if (!(await owner())) return;
    confirm('Start with no records?', "The records that couldn't be opened are kept aside on this iPhone, and Google Sheets backup is turned off.", 'Start fresh', () => {
      try {
        replace(initialState(getLocales()[0]?.currencyCode ?? 'USD'));
        // Otherwise the next entry would overwrite the backup in the spreadsheet.
        setSheetsConfig({ url: '', error: '', lastAt: 0, checksum: 0 });
      } catch (failure) {
        report('Could not start fresh')(failure);
      }
    });
  };

  return (
    <Screen>
      <T bold size={24}>Your records couldn't be opened</T>
      <Note>Nothing has been deleted. Try again first. If that doesn't help, restore a backup.</Note>
      <Button title="Try again" onPress={retry} />
      <Card title="Automatic backups">
        {snapshots.map((s) => <Row key={s.file.name} icon="time" title={formatDateTime(s.at)} onPress={() => open(s)} />)}
        {snapshots.length === 0 ? <Row title="None saved on this iPhone" /> : null}
      </Card>
      <Card title="More">
        <Row icon="cloud-download" title="Restore from a backup file" onPress={() => void restoreFile().catch(report('Restore failed'))} />
        <Row icon="share" title="Share the unopened records" subtitle="The database file, for repair" onPress={() => void share(currentDatabaseFile().uri).catch(report('Could not share'))} />
      </Card>
      <Button kind="danger" title="Start fresh" onPress={() => void startFresh().catch(report('Could not start fresh'))} />
      <Note>Details: {error instanceof Error ? error.message : String(error)}</Note>
    </Screen>
  );
}
