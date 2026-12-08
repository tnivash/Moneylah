import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { needsDaily, parseSnapshotName, snapshotName, toDelete, type SnapshotReason } from '../core/autoBackup';
import { toBackup } from '../core/backup';
import type { State } from '../core/types';
import { usePreferences } from './preferences';
import { useStore } from './store';

/** About a week of daily copies, plus a few made before clearing or restoring. */
const KEEP = 10;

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

/**
 * Saves a copy of the records on this device. A daily copy is made once a day, and only when there
 * are transactions, so clearing the app doesn't push older copies out. Returns whether one was saved.
 */
export async function saveSnapshot(state: State, reason: SnapshotReason, now = Date.now()): Promise<boolean> {
  const names = files().map((file) => file.name);
  if (reason === 'daily' && (state.txns.length === 0 || !needsDaily(names, now))) return false;
  // A copy made before clearing or restoring is never replaced, even by another made in the same minute.
  const taken = reason !== 'daily' && names.includes(snapshotName(now, reason));
  const file = new File(folder(), snapshotName(now, reason, taken));
  file.create({ overwrite: true });
  await file.write(toBackup(state));
  for (const name of toDelete([...new Set([...names, file.name])], KEEP)) new File(folder(), name).delete();
  return true;
}

/** Saves the daily copy when the app opens or comes forward on a new day. */
export function AutoBackupSync() {
  const { state } = useStore();
  const { autoBackup } = usePreferences();
  const [activations, setActivations] = useState(0);
  const hasRecords = state.txns.length > 0;

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setActivations((n) => n + 1); });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!autoBackup || !hasRecords) return;
    saveSnapshot(state, 'daily').catch((error: unknown) => console.warn('Automatic backup failed', error));
    // Only opening the app, coming forward or the first transaction should trigger it, not every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoBackup, activations, hasRecords]);

  return null;
}
