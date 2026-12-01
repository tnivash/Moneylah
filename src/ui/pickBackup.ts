import { File } from 'expo-file-system';
import { fromBackup } from '../core/backup';
import type { State } from '../core/types';

const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

/** Lets the user choose a backup file and reads it. null if they cancel. */
export async function pickBackup(): Promise<State | null> {
  const picked = await File.pickFileAsync({ mimeTypes: 'application/json' });
  if (picked.canceled) return null;
  if (picked.result.size > MAX_BACKUP_BYTES) throw new Error('The file is too large to be a backup.');
  return fromBackup(await picked.result.text());
}
