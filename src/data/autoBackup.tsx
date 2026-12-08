import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { parseSnapshotName, snapshotName, superseded, toDelete, type SnapshotReason } from '../core/autoBackup';
import { toBackup } from '../core/backup';
import { localDay } from '../core/csv';
import type { State } from '../core/types';
import { usePreferences } from './preferences';
import { useStore } from './store';

/** About a week of daily copies, plus a few made before clearing or restoring. */
const KEEP = 10;
/** Waits for a burst of edits to finish. */
const DELAY = 3_000;

const folder = () => {
  const dir = new Directory(Paths.document, 'Backups');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
};
const files = () => folder().list().filter((item): item is File => item instanceof File && !!parseSnapshotName(item.name));

export interface Snapshot {
  file: File;
  at: number;
  reason: SnapshotReason;
}

/** Newest first. */
export function listSnapshots(): Snapshot[] {
  return files()
    .map((file) => ({ file, ...parseSnapshotName(file.name)! }))
    .sort((a, b) => b.at - a.at || b.file.name.localeCompare(a.file.name));
}

let queue: Promise<unknown> = Promise.resolve();
/** What today's copy holds, so unchanged records aren't written again. */
let daily: { state: State; day: string } | null = null;

async function write(state: State, reason: SnapshotReason, now: number): Promise<boolean> {
  const day = localDay(now);
  if (reason === 'daily' && (state.txns.length === 0 || (daily?.state === state && daily.day === day))) return false;
  const dir = folder();
  // A copy made before clearing or restoring is never replaced, even by another made in the same minute.
  const taken = reason !== 'daily' && new File(dir, snapshotName(now, reason)).exists;
  const name = snapshotName(now, reason, taken);
  // Written aside first, so a copy cut short never replaces a good one.
  const partial = new File(dir, `${name}.partial`);
  partial.create({ overwrite: true });
  await partial.write(toBackup(state));
  partial.moveSync(new File(dir, name), { overwrite: true });
  if (reason === 'daily') daily = { state, day };
  const names = files().map((file) => file.name);
  const replaced = superseded(names, name);
  const old = [...replaced, ...toDelete(names.filter((n) => !replaced.includes(n)), KEEP)];
  for (const n of old) new File(dir, n).delete();
  return true;
}

/**
 * Saves a copy of the records on this device. There is one daily copy per day, holding the latest
 * records, and only when there are transactions, so clearing the app doesn't push older copies out.
 * Copies are written one at a time. Returns whether one was saved.
 */
export function saveSnapshot(state: State, reason: SnapshotReason, now = Date.now()): Promise<boolean> {
  const saved = queue.then(() => write(state, reason, now));
  queue = saved.catch(() => {});
  return saved;
}

/** Keeps today's copy up to date: shortly after changes, and straight away when the app is left. */
export function AutoBackupSync() {
  const { state } = useStore();
  const { autoBackup } = usePreferences();
  const [activations, setActivations] = useState(0);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setActivations((n) => n + 1); });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!autoBackup) return;
    const save = () => void saveSnapshot(state, 'daily').catch((error: unknown) => console.warn('Automatic backup failed', error));
    const timer = setTimeout(save, DELAY);
    const sub = AppState.addEventListener('change', (s) => { if (s !== 'active') save(); });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [state, autoBackup, activations]);

  return null;
}
