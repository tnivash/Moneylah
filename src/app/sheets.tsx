import { useEffect, useState } from 'react';
import { Alert, Platform, Share } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { appsScript, isScriptUrl } from '../core/googleSheets';
import { backUpToSheets, resetSync, setSheetsConfig, sheetsStatus, useSheetsConfig } from '../data/sheets';
import { formatDateTime } from '../data/preferences';
import { useStore } from '../data/store';
import { Button, Card, confirm, Field, Note, Row, Screen } from '../ui/kit';

export default function GoogleSheets() {
  const { state } = useStore();
  const config = useSheetsConfig();
  const [url, setUrl] = useState(config.url);
  const [busy, setBusy] = useState(false);

  // Made once, so the script shared earlier stays valid.
  useEffect(() => {
    if (!config.secret) setSheetsConfig({ secret: `${randomUUID()}${randomUUID()}`.replace(/-/g, '') });
  }, [config.secret]);

  const backUp = async () => {
    setBusy(true);
    await backUpToSheets(state, true);
    setBusy(false);
  };

  // A valid link connects and backs up on its own; later changes follow automatically.
  useEffect(() => {
    // Another phone's "link and key" can be pasted whole.
    const [link = '', key = ''] = url.trim().split(/\s+/);
    const known = /^[a-f0-9]{32,}$/i.test(key) && key !== config.secret;
    if ((link === config.url && !known) || !isScriptUrl(link)) return;
    if (known) setSheetsConfig({ secret: key });
    resetSync();
    setSheetsConfig({ url: link, error: '', lastAt: 0, checksum: 0 });
    void backUp();
  }, [url]);

  return (
    <Screen>
      <Note>Your transactions, notes and account balances are copied to a spreadsheet in your own Google account, shortly after you change them while the app is open. Install Moneylah! on another phone and paste the same link there: both phones then keep the same accounts and transactions automatically. If two phones change the same record, the phone that syncs second keeps its own version.</Note>
      <Card title="1. Add the script">
        <Row icon="share" title="Share the script" subtitle={Platform.OS === 'ios' ? 'Send it to your computer, for example by AirDrop' : 'Send it to your computer'} onPress={() => void Share.share({ message: appsScript(config.secret) }).catch(() => {})} />
      </Card>
      <Note>On a computer, create a new Google Sheet. Open Extensions &gt; Apps Script, replace everything with this script and save. Choose Deploy &gt; New deployment &gt; Web app, set Execute as to Me and Who has access to Anyone, then Deploy and allow access. Copy the Web app URL.</Note>
      <Card title="2. Paste the web app URL">
        <Field label="Link" value={url} onChangeText={setUrl} placeholder="https://script.google.com/…" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      </Card>
      {url.trim() && !isScriptUrl(url.trim().split(/\s+/)[0]) ? <Note>That is not a Web app URL. It starts with https://script.google.com/ and ends with /exec.</Note> : null}
      {config.url ? (
        <Card>
          <Row icon={config.error ? 'alert-circle' : 'checkmark-circle'} title={busy ? 'Backing up…' : sheetsStatus(config)} subtitle={config.error || undefined} />
          <Row icon={config.syncError ? 'alert-circle' : 'sync'} title={config.syncError ? 'Phones not in step' : config.syncAt ? `Phones in step ${formatDateTime(config.syncAt)}` : 'Waiting to sync phones'} subtitle={config.syncError || undefined} />
        </Card>
      ) : null}
      {config.url ? <Card title="Another phone"><Row icon="phone-portrait" title="Share the link and key" subtitle="Paste it into the Link box on the other phone, in this same screen" onPress={() => void Share.share({ message: `${config.url} ${config.secret}` }).catch(() => {})} /></Card> : null}
      <Note>Every change also updates a backup file named Moneylah backup.json in your Google Drive; to restore it, use Restore from backup in Settings and pick that file. Each backup replaces the three Moneylah! tabs; use File &gt; Version history in Google Sheets to see earlier copies. It can't be restored into the app, so keep using backup files for that. Keep the script and link private.</Note>
      {config.url ? <Button kind="danger" title="Disconnect" onPress={() => confirm('Stop backing up?', 'Your spreadsheet is kept. Delete the deployment in Apps Script to disable the link.', 'Disconnect', () => { setUrl(''); resetSync(); setSheetsConfig({ url: '', error: '', lastAt: 0, checksum: 0 }); })} /> : null}
    </Screen>
  );
}
