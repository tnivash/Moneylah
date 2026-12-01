import type { Txn, TxnKind } from './types.ts';

export interface NoteSuggestion {
  note: string;
  /** The category last used with this note. */
  categoryId: string | null;
}

/** Longer notes are one-off details rather than something to repeat. */
const MAX_LENGTH = 40;

/**
 * Earlier notes worth offering on a new entry of the same kind. Typed text narrows them;
 * notes used in the chosen category come first, then ones starting with the typed text,
 * then the most used and most recent.
 */
export function noteSuggestions(txns: Txn[], kind: TxnKind, typed: string, inCategory: ((categoryId: string | null) => boolean) | null, limit = 6): NoteSuggestion[] {
  const query = typed.trim().toLowerCase();
  const found = new Map<string, NoteSuggestion & { count: number; last: number; matches: number }>();
  for (const t of txns) {
    if (t.kind !== kind) continue;
    const note = t.note.trim();
    const key = note.toLowerCase();
    if (!note || note.length > MAX_LENGTH || key === query || (query && !key.includes(query))) continue;
    const entry = found.get(key) ?? { note, categoryId: t.categoryId, count: 0, last: -Infinity, matches: 0 };
    entry.count++;
    // The latest spelling and category win.
    if (t.date >= entry.last) Object.assign(entry, { note, categoryId: t.categoryId, last: t.date });
    if (inCategory?.(t.categoryId)) entry.matches++;
    found.set(key, entry);
  }
  const starts = (note: string) => (query && note.toLowerCase().startsWith(query) ? 1 : 0);
  return [...found.values()]
    .sort((a, b) => Number(b.matches > 0) - Number(a.matches > 0) || starts(b.note) - starts(a.note) || b.count - a.count || b.last - a.last)
    .slice(0, limit)
    .map(({ note, categoryId }) => ({ note, categoryId }));
}
