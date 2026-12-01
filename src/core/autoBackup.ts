import { localDay } from './csv.ts';

/** Daily copies, and the ones saved just before data is cleared or replaced. */
export type SnapshotReason = 'daily' | 'before-clear' | 'before-restore';

const PATTERN = /^moneylah-auto-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(?:-(before-clear|before-restore))?\.json$/;
const pad = (n: number) => String(n).padStart(2, '0');

/** For example moneylah-auto-2026-12-01-0905.json, so names sort by time. */
export function snapshotName(ms: number, reason: SnapshotReason): string {
  const d = new Date(ms);
  return `moneylah-auto-${localDay(ms)}-${pad(d.getHours())}${pad(d.getMinutes())}${reason === 'daily' ? '' : `-${reason}`}.json`;
}

export function parseSnapshotName(name: string): { day: string; at: number; reason: SnapshotReason } | null {
  const m = PATTERN.exec(name);
  if (!m) return null;
  const [, y, mo, d, h, min, reason] = m;
  return { day: `${y}-${mo}-${d}`, at: +new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(min)), reason: (reason as SnapshotReason | undefined) ?? 'daily' };
}

/** Earlier daily copies of the same day, which `latest` takes the place of. */
export function superseded(names: string[], latest: string): string[] {
  const newest = parseSnapshotName(latest);
  if (newest?.reason !== 'daily') return [];
  return names.filter((name) => {
    const info = parseSnapshotName(name);
    return name !== latest && info?.reason === 'daily' && info.day === newest.day;
  });
}

/** Backups beyond the newest `keep`, to be removed. Other files are left alone. */
export const toDelete = (names: string[], keep: number) => names.filter((name) => parseSnapshotName(name)).sort().reverse().slice(keep);
