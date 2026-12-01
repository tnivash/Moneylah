import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import { Directory, File, Paths } from 'expo-file-system';
import type { State } from '../core/types';

const COLLECTIONS = ['accounts', 'categories', 'txns', 'budgets', 'rates'] as const;

const NAME = 'pocket-ledger.db';
let connection: SQLiteDatabase | null = null;

/** Opened when first needed, so a damaged file can be reported instead of stopping the app at launch. */
function database(): SQLiteDatabase {
  if (connection) return connection;
  const next = openDatabaseSync(NAME);
  try {
    next.execSync('CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (kind, id));');
    next.execSync('CREATE TABLE IF NOT EXISTS local (key TEXT PRIMARY KEY, json TEXT NOT NULL);');
  } catch (error) {
    next.closeSync();
    throw error;
  }
  connection = next;
  return next;
}

const UPSERT_LOCAL = 'INSERT INTO local (key, json) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET json = excluded.json';

/** Settings of this device only: never part of backups or restores. null when missing or unreadable. */
export function loadLocal<T>(key: string): T | null {
  try {
    const row = database().getFirstSync<{ json: string }>('SELECT json FROM local WHERE key = ?', key);
    return row ? (JSON.parse(row.json) as T) : null;
  } catch (error) {
    console.warn(`Could not read the ${key} settings`, error);
    return null;
  }
}
export const saveLocal = (key: string, value: unknown) => void database().runSync(UPSERT_LOCAL, key, JSON.stringify(value));

/** Where expo-sqlite keeps its databases. */
const databaseFile = (name: string) => new File(new Directory(Paths.document, 'SQLite'), name);
export const currentDatabaseFile = () => databaseFile(NAME);

/**
 * Starts a new database holding `state`, after the old one couldn't be read. The old file is
 * renamed rather than deleted, and device settings are carried over if they can still be read.
 */
export function replaceDatabase(state: State, now = Date.now()): void {
  let local: { key: string; json: string }[] = [];
  try {
    local = database().getAllSync<{ key: string; json: string }>('SELECT key, json FROM local');
  } catch (error) {
    console.warn('Device settings could not be carried over', error);
  }
  connection?.closeSync();
  connection = null;
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    const file = databaseFile(`${NAME}${suffix}`);
    if (file.exists) file.moveSync(databaseFile(`pocket-ledger-damaged-${now}.db${suffix}`));
  }
  for (const row of local) database().runSync(UPSERT_LOCAL, row.key, row.json);
  saveState(null, state);
}

/** null when nothing has been saved yet. */
export function loadState(): State | null {
  const rows = database().getAllSync<{ kind: string; json: string }>('SELECT kind, json FROM records ORDER BY rowid');
  if (rows.length === 0) return null;
  const out: Record<string, unknown> = { accounts: [], categories: [], txns: [], budgets: [], rates: [] };
  for (const row of rows) {
    // Defaults cover settings saved by earlier versions.
    if (row.kind === 'settings') out.settings = { cycleDay: 1, categorySet: 0, autoRates: true, ratesUpdated: 0, lastBackup: 0, ...JSON.parse(row.json) };
    else (out[row.kind] as unknown[]).push(JSON.parse(row.json));
  }
  if (!out.settings) throw new Error('The database has no settings record.');
  return out as unknown as State;
}

/** Writes only what changed, atomically. Unchanged records keep the same object reference. */
export function saveState(previous: State | null, next: State): void {
  const db = database();
  const put = (kind: string, id: string, value: unknown) =>
    db.runSync(
      'INSERT INTO records (kind, id, json) VALUES (?, ?, ?) ON CONFLICT (kind, id) DO UPDATE SET json = excluded.json',
      kind, id, JSON.stringify(value),
    );
  db.withTransactionSync(() => {
    for (const kind of COLLECTIONS) {
      const before = new Map<string, unknown>((previous?.[kind] ?? []).map((item) => [item.id, item]));
      for (const item of next[kind]) {
        if (before.get(item.id) !== item) put(kind, item.id, item);
        before.delete(item.id);
      }
      for (const id of before.keys()) db.runSync('DELETE FROM records WHERE kind = ? AND id = ?', kind, id);
    }
    if (previous?.settings !== next.settings) put('settings', 'settings', next.settings);
  });
}
