import { Alert, Linking, Platform, View } from 'react-native';
import { router } from 'expo-router';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { resetData } from '../../../core/actions';
import { fromBackup, toBackup } from '../../../core/backup';
import { localDay, toCsv } from '../../../core/csv';
import { demoState } from '../../../core/seed';
import { otherCurrencies, toSingleCurrency } from '../../../core/singleCurrency';
import { toSheets } from '../../../core/excel';
import { toXlsx } from '../../../core/xlsx';
import { addExtraCategories } from '../../../data/extraCategories';
import { multiCurrency } from '../../../data/features';
import { listSnapshots, saveSnapshot } from '../../../data/autoBackup';
import { clock, formatDateTime, setPreferences, usePreferences } from '../../../data/preferences';
import { setSheetsConfig, sheetsStatus, useSheetsConfig } from '../../../data/sheets';
import { useLedger } from '../../../data/store';
import { backupStatus, useDriveBackup } from '../../../ui/driveBackup';
import { authenticate, canLock } from '../../../ui/LockGate';
import { Button, Card, confirm, Note, Row, Screen, Segmented } from '../../../ui/kit';
import { Toggle } from '../../../ui/Toggle';

const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
const ios = Platform.OS === 'ios';
const backupTitle = ios ? 'Back up to iCloud Drive' : 'Back up to a folder';
const report = (title: string) => (error: unknown) => Alert.alert(title, error instanceof Error ? error.message : String(error));

const showBackTapHelp = () =>
  Alert.alert(
    'Add a transaction with Back Tap',
    '1. In Shortcuts, tap +, add the Moneylah! action "Add Transaction", then close it.\n\n2. In iPhone Settings, go to Accessibility > Touch > Back Tap > Double Tap and choose that shortcut.',
    [
      { text: 'Close', style: 'cancel' },
      { text: 'Open Shortcuts', onPress: () => void Linking.openURL('shortcuts://').catch(report('Could not open Shortcuts')) },
    ],
  );

/** Shares through a temporary file that is removed afterwards. */
async function share(name: string, content: string | Uint8Array, mimeType: string, UTI: string) {
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  try {
    await file.write(content);
    await Sharing.shareAsync(file.uri, { mimeType, UTI });
  } finally {
    // Android apps may read the file after sharing returns; it stays in the app's private cache.
    if (ios && file.exists) file.delete();
  }
}

/** Android keeps shared exports and backups in the app's cache until they are cleared. */
function deleteSharedFiles() {
  try {
    for (const item of Paths.cache.list()) if (item instanceof File && item.name.startsWith('moneylah-')) item.delete();
  } catch (error) {
    console.warn('Could not remove shared files', error);
  }
}

export default function Settings() {
  const { state, update } = useLedger();
  const { settings } = state;
  const today = localDay(Date.now());
  const backUp = useDriveBackup();
  const sheets = useSheetsConfig();
  const preferences = usePreferences();

  const clearAll = () =>
    confirm('Clear all data?', 'All transactions, accounts, people, budgets and categories on this device will be deleted, and Google Sheets backup will be turned off. Your settings are kept. A backup is saved first, so you can restore it from Automatic backups.', 'Clear all', () => {
      void (async () => {
        await saveSnapshot(state, 'before-clear');
        if (!update((s) => addExtraCategories(resetData(s)))) return;
        setSheetsConfig({ url: '', error: '', lastAt: 0, checksum: 0 });
        if (!ios) deleteSharedFiles();
        Alert.alert('All data cleared', 'To undo, open Automatic backups and restore the copy saved before clearing.');
      })().catch(report('Nothing was cleared, because a backup could not be saved first'));
    });
  const lastSnapshot = (() => {
    try {
      return listSnapshots()[0];
    } catch {
      return undefined;
    }
  })();
  const autoStatus = !preferences.autoBackup ? 'Off' : lastSnapshot ? `On · last saved ${formatDateTime(lastSnapshot.at)}` : 'On · saved once a day';

  // Built when tapped, and async so a failure is reported like the other exports.
  const exportExcel = async () => share(`moneylah-${today}.xlsx`, toXlsx(toSheets(state)), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'org.openxmlformats.spreadsheetml.sheet');

  const setLock = async (on: boolean) => {
    if (on && !(await canLock())) return Alert.alert('No device passcode', ios ? 'Set up Face ID or a passcode on this device first.' : 'Set up a screen lock on this device first.');
    if (!(await authenticate())) return;
    update((s) => ({ ...s, settings: { ...s.settings, lockEnabled: on, hideWidgetAmounts: on ? true : s.settings.hideWidgetAmounts } }));
  };

  const restore = async () => {
    const picked = await File.pickFileAsync({ mimeTypes: 'application/json' });
    if (picked.canceled) return;
    if (picked.result.size > MAX_BACKUP_BYTES) throw new Error('The file is too large to be a backup.');
    const backup = fromBackup(await picked.result.text());
    const restored = multiCurrency ? backup : toSingleCurrency(backup);
    if (!restored) throw new Error(`This backup uses more than one currency (${[...new Set([backup.settings.baseCurrency, ...otherCurrencies(backup)])].join(', ')}). This app uses only one, so it can't restore it.`);
    confirm('Replace all data?', `The backup holds ${restored.txns.length} transactions. Everything currently in the app will be replaced; a copy is saved first in Automatic backups.`, 'Replace', () => {
      void (async () => {
        await saveSnapshot(state, 'before-restore');
        // The app lock and backup date stay as they are on this device.
        if (update((s) => addExtraCategories({ ...restored, settings: { ...restored.settings, lockEnabled: s.settings.lockEnabled, lastBackup: s.settings.lastBackup } }))) Alert.alert('Backup restored');
      })().catch(report('Nothing was restored, because a copy of the current data could not be saved first'));
    });
  };

  return (
    <Screen>
      <Card title="Money">
        <Row icon="cash" title={multiCurrency ? 'Currencies and rates' : 'Currency'} value={settings.baseCurrency} onPress={() => router.push('/rates')} />
        <Row icon="pricetags" title="Categories" onPress={() => router.push('/categories')} />
        <Row icon="speedometer" title="Budgets" subtitle="Monthly limits and what is left" onPress={() => router.push('/budgets')} />
      </Card>
      <Card title="Investments">
        <Row icon="trending-up" title="Live prices" subtitle="Looks up the funds and stocks you link">
          <Toggle accessibilityLabel="Live prices" value={preferences.livePrices} onValueChange={(on) => setPreferences({ livePrices: on })} />
        </Row>
      </Card>
      <Note>Live prices send only a fund code or stock symbol to mfapi.in and Yahoo Finance, when the app opens. Your name, amounts and accounts are never sent. Yahoo Finance is an unofficial source and may change or stop.</Note>
      <Card title="Theme">
        <View style={{ paddingVertical: 8 }}>
          <Segmented value={preferences.theme} onChange={(theme) => setPreferences({ theme })} options={[{ value: 'auto', label: 'Automatic' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
        </View>
      </Card>
      <Card title="Time format">
        <View style={{ paddingVertical: 8 }}>
          <Segmented value={preferences.clock ?? clock()} onChange={(choice) => setPreferences({ clock: choice })} options={[{ value: '12', label: '12-hour (2:30 PM)' }, { value: '24', label: '24-hour (14:30)' }]} />
        </View>
      </Card>
      <Card title="Widget">
        <Row icon="apps" title="Home screen widget" subtitle="Choose what it shows and how it looks" onPress={() => router.push('/widget-settings')} />
      </Card>
      {ios ? (
        <Card title="Shortcuts">
          <Row icon="phone-portrait" title="Back Tap to add a transaction" onPress={showBackTapHelp} />
        </Card>
      ) : null}
      <Card title="Privacy">
        <Row icon="lock-closed" title={ios ? 'Lock with Face ID or passcode' : 'Lock with fingerprint or screen lock'}>
          <Toggle accessibilityLabel="App lock" value={settings.lockEnabled} onValueChange={(on) => void setLock(on).catch(report('Could not change app lock'))} />
        </Row>
        <Row icon="eye-off" title="Hide amounts in widget">
          <Toggle accessibilityLabel="Hide amounts in widget" value={settings.hideWidgetAmounts} onValueChange={(on) => { update((s) => ({ ...s, settings: { ...s.settings, hideWidgetAmounts: on } })); }} />
        </Row>
      </Card>
      <Card title="Your data">
        <Row icon="grid" title="Export to Excel" onPress={() => void exportExcel().catch(report('Export failed'))} />
        <Row icon="document-text" title="Export CSV" onPress={() => void share(`moneylah-${today}.csv`, toCsv(state), 'text/csv', 'public.comma-separated-values-text').catch(report('Export failed'))} />
        <Row icon="time" title="Automatic backups" subtitle={autoStatus} onPress={() => router.push('/auto-backups')} />
        <Row icon="cloud-upload" title={backupTitle} subtitle={backupStatus(settings.lastBackup)} onPress={backUp} />
        <Row icon="logo-google" title="Google Sheets backup" subtitle={sheetsStatus(sheets)} onPress={() => router.push('/sheets')} />
        <Row icon="share" title="Share a backup" onPress={() => void share(`moneylah-backup-${today}.json`, toBackup(state), 'application/json', 'public.json').catch(report('Backup failed'))} />
        <Row icon="cloud-download" title="Restore from backup" onPress={() => void restore().catch(report('Restore failed'))} />
      </Card>
      <Note>Automatic backups stay on this {ios ? 'iPhone' : 'phone'} and are removed if you delete the app. To keep a copy elsewhere, tap {backupTitle} now and then and pick {ios ? 'a folder there' : 'where to save it'}. Backup files are not encrypted, so keep them somewhere private.</Note>
      <Button kind="danger" title="Clear all data" onPress={clearAll} />
      {__DEV__ ? (
        <Card title="Development">
          <Row icon="flask" title="Load sample data" onPress={() => confirm('Load sample data?', 'Everything currently in the app will be replaced.', 'Replace', () => { update((s) => addExtraCategories({ ...demoState(s.settings.baseCurrency), settings: { ...s.settings, categorySet: 0 } })); })} />
        </Card>
      ) : null}
    </Screen>
  );
}
