import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { isScriptUrl, sheetsData } from '../core/googleSheets';
import { fromBackup, toBackup } from '../core/backup';
import { mergeRecords, recordsOf, sameRecords, type Records } from '../core/sync';
import type { State } from '../core/types';
import { crc32 } from '../core/zip';
import { loadLocal, saveLocal } from './db';
import { formatDateTime } from './preferences';
import { useStore } from './store';

export interface SheetsConfig {
  url: string;
  secret: string;
  /** When the last successful backup finished, or 0. */
  lastAt: number;
  /** Checksum of what was last saved, so unchanged records aren't sent again. */
  checksum: number;
  error: string;
  /** The shared copy this phone last agreed with, and any trouble keeping in step with other phones. */
  syncRev: number;
  syncAt: number;
  syncError: string;
}

const EMPTY: SheetsConfig = { url: '', secret: '', lastAt: 0, checksum: 0, error: '', syncRev: 0, syncAt: 0, syncError: '' };
const TIMEOUT = 30_000;
/** Waits for a burst of edits to finish. Short, because iOS soon suspends an app that is left. */
const DELAY = 3_000;
/** Other devices' changes are looked for this often while the app is open, and edits are sent after this long. */
const POLL = 15_000;
const SEND_DELAY = 1_000;

let config: SheetsConfig = { ...EMPTY, ...loadLocal<SheetsConfig>('sheets') };
const listeners = new Set<() => void>();

export function setSheetsConfig(change: Partial<SheetsConfig>) {
  config = { ...config, ...change };
  saveLocal('sheets', config);
  listeners.forEach((listener) => listener());
}

/** Forget what was agreed with the old shared copy, when the link changes or is removed. */
export function resetSync() {
  saveLocal('syncBase', null);
  setSheetsConfig({ syncRev: 0, syncAt: 0, syncError: '' });
}

export const useSheetsConfig = () =>
  useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => config);

export function sheetsStatus({ url, lastAt, error }: SheetsConfig) {
  if (!url) return 'Not set up';
  if (error) return 'Last attempt failed';
  return lastAt ? `Backed up ${formatDateTime(lastAt)}` : 'Not backed up yet';
}

async function send(state: State, force: boolean) {
  const { url, secret, checksum } = config;
  if (!isScriptUrl(url)) return;
  // An empty app must not wipe an earlier backup on its own.
  if (!force && state.txns.length === 0) return;
  const sheets = sheetsData(state);
  const next = crc32(new TextEncoder().encode(JSON.stringify(sheets)));
  if (!force && next === checksum) return;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT);
  let error = '';
  try {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ secret, sheets }), signal: abort.signal });
    const text = await response.text();
    let reply: { ok?: boolean; error?: string } | null = null;
    try { reply = JSON.parse(text) as { ok?: boolean; error?: string }; } catch { /* not JSON */ }
    if (!reply) {
      // A sign-in page means the web app isn't open to this app; anything else is Google reporting a fault.
      const page = text.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      error = /sign in|accounts\.google\.com|ServiceLogin/i.test(text)
        ? 'Google asked for a sign-in. Deploy the web app with Who has access set to Anyone, then paste the new link.'
        : `Google answered with an error (${response.status}): ${page.slice(0, 160) || 'no details'}`;
    } else if (!reply.ok) error = String(reply.error ?? 'The script reported a problem.');
  } catch {
    error = 'Could not reach Google. Check your internet connection.';
  } finally {
    clearTimeout(timer);
  }
  // The connection may have been changed or removed while waiting.
  if (config.url !== url) return;
  setSheetsConfig(error ? { error } : { error: '', lastAt: Date.now(), checksum: next });
}

type Reply = { ok?: boolean; error?: string; sync?: boolean; conflict?: boolean; same?: boolean; driveError?: string; rev?: number; data?: string };

async function post(url: string, payload: unknown): Promise<{ reply: Reply } | { error: string }> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT);
  try {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload), signal: abort.signal });
    const text = await response.text();
    try { return { reply: JSON.parse(text) as Reply }; } catch { return { error: `Google answered with an error (${response.status}).` }; }
  } catch {
    return { error: 'Could not reach Google. Check your internet connection.' };
  } finally {
    clearTimeout(timer);
  }
}

export interface SyncApi {
  get: () => State;
  update: (change: (state: State) => State) => boolean;
}

/**
 * Brings this phone and the shared copy in your Google account together: newer records from
 * other phones arrive, and this phone's changes are sent. `full` also looks for other phones' changes.
 */
async function syncOnce(api: SyncApi, full: boolean) {
  const { url, secret } = config;
  if (!isScriptUrl(url)) return;
  const fail = (syncError: string) => { if (config.url === url) setSheetsConfig({ syncError }); };
  for (let attempt = 0; attempt < 3; attempt++) {
    const base = loadLocal<Records>('syncBase');
    if (!full && attempt === 0 && base && sameRecords(recordsOf(api.get()), base)) return;
    const pulled = await post(url, { secret, action: 'pull', since: base ? config.syncRev : 0 });
    if ('error' in pulled) return fail(pulled.error);
    if (!pulled.reply.sync) return fail(pulled.reply.error?.includes('key does not match') ? pulled.reply.error : 'Update the script to keep your phones in step. Share it again, paste it in Apps Script and deploy a new version.');
    if (config.url !== url) return;
    const rev = pulled.reply.rev ?? 0;
    const data = pulled.reply.data ?? '';

    const before = api.get();
    const local = recordsOf(before);
    let merged = local;
    let remote: Records | null = null;
    if (pulled.reply.same && base) {
      // The shared copy hasn't changed: only this phone's own changes, if any, need sending.
      if (sameRecords(local, base)) return void setSheetsConfig({ syncAt: Date.now(), syncError: '' });
    } else if (data) {
      try { remote = recordsOf(fromBackup(data)); } catch { return fail('The shared copy in Google could not be read.'); }
      if (!(base && rev === config.syncRev)) merged = mergeRecords(base, local, remote);
    }
    if (!sameRecords(merged, local)) {
      let next: State;
      try { next = fromBackup(toBackup({ ...before, ...merged })); } catch { return fail('Changes from another phone could not be joined with this one.'); }
      if (!api.update((s) => ({ ...s, accounts: next.accounts, categories: next.categories, txns: next.txns, budgets: next.budgets }))) return fail('Could not save changes from another phone.');
    }
    if (remote && sameRecords(merged, remote)) {
      saveLocal('syncBase', merged);
      return void setSheetsConfig({ syncRev: rev, syncAt: Date.now(), syncError: '' });
    }
    const sent = await post(url, { secret, action: 'push', baseRev: rev, data: toBackup({ ...api.get(), ...merged }) });
    if ('error' in sent) return fail(sent.error);
    if (sent.reply.conflict) continue; // another phone saved in between: look again
    if (!sent.reply.ok) return fail(String(sent.reply.error ?? 'The script reported a problem.'));
    if (config.url !== url) return;
    saveLocal('syncBase', merged);
    return void setSheetsConfig({ syncRev: sent.reply.rev ?? rev, syncAt: Date.now(), syncError: sent.reply.driveError ? `Synced, but the backup file could not be saved to Google Drive: ${sent.reply.driveError.slice(0, 120)}` : '' });
  }
  fail('Another phone kept changing the records. Will try again shortly.');
}

let syncQueue: Promise<void> = Promise.resolve();
export function syncRecords(api: SyncApi, full = true) {
  syncQueue = syncQueue.then(() => syncOnce(api, full)).catch((error: unknown) => console.log('Sync failed', error));
  return syncQueue;
}

/** One upload at a time, in order, so older records never overwrite newer ones. */
let queue: Promise<void> = Promise.resolve();
export function backUpToSheets(state: State, force = false) {
  queue = queue.then(() => send(state, force)).catch((error: unknown) => console.log('Sheets backup failed', error));
  return queue;
}

/** Backs up shortly after records change, and when the app comes forward. */
export function SheetsSync() {
  const { state, update } = useStore();
  const { url } = useSheetsConfig();
  const [activations, setActivations] = useState(0);
  const seen = useRef(-1);
  const latest = useRef(state);
  latest.current = state;
  const api = useRef<SyncApi>({ get: () => latest.current, update });
  api.current.update = update;

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setActivations((n) => n + 1); });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!url) return;
    // Noted only once it runs, so an edit straight after opening the app doesn't cancel the look for other devices' changes.
    const sync = setTimeout(() => { void syncRecords(api.current, activations !== seen.current); seen.current = activations; }, SEND_DELAY);
    const backup = setTimeout(() => void backUpToSheets(state), DELAY);
    return () => { clearTimeout(sync); clearTimeout(backup); };
  }, [state, url, activations]);

  // Other phones' changes arrive while the app is open.
  useEffect(() => {
    if (!url) return;
    const id = setInterval(() => { if (AppState.currentState === 'active') void syncRecords(api.current); }, POLL);
    return () => clearInterval(id);
  }, [url]);

  return null;
}
