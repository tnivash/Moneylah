import type { State } from './types.ts';
import { localDay } from './csv.ts';
import { toSheets } from './excel.ts';
import type { Cell } from './xlsx.ts';

/** A deployed Apps Script web app. Records are never sent anywhere else. */
export const isScriptUrl = (url: string) => /^https:\/\/script\.google\.com\/(macros|a\/macros\/[^/\s]+)\/s\/[A-Za-z0-9_-]+\/exec$/.test(url);

const pad = (n: number) => String(n).padStart(2, '0');

function value(cell: Cell): string | number {
  if (cell === null) return '';
  // Sheets would run text such as "=1+1" as a formula.
  if (typeof cell === 'string') return /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell;
  if ('value' in cell) return cell.value;
  if ('day' in cell) return localDay(cell.day);
  const d = new Date(cell.date);
  return `${localDay(cell.date)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The tabs to write, each starting with its headings. */
export const sheetsData = (state: State, now = Date.now()) =>
  toSheets(state, now).map((sheet) => ({ name: `Moneylah ${sheet.name}`, rows: [sheet.columns.map((c) => c.title as string | number), ...sheet.rows.map((row) => row.map(value))] }));

/** The script the user pastes into their own spreadsheet. `secret` stops anyone else writing to it. */
export const appsScript = (secret: string) => `// Moneylah! backup. Keep this private: it contains your key.
const SECRET = '${secret}';

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const body = JSON.parse(e.postData.contents);
    if (body.secret !== SECRET) return reply({ ok: false, error: 'The key does not match. Paste the latest script and deploy a new version.' });
    const book = SpreadsheetApp.getActiveSpreadsheet();
    // Keeps your phones in step: one hidden tab holds the latest copy of your records.
    if (body.action === 'pull' || body.action === 'push') return sync(book, body);
    body.sheets.forEach(function (tab) {
      const sheet = book.getSheetByName(tab.name) || book.insertSheet(tab.name);
      const rows = tab.rows.length;
      const columns = tab.rows[0].length;
      if (sheet.getMaxRows() < rows) sheet.insertRowsAfter(sheet.getMaxRows(), rows - sheet.getMaxRows());
      if (sheet.getMaxColumns() < columns) sheet.insertColumnsAfter(sheet.getMaxColumns(), columns - sheet.getMaxColumns());
      sheet.getRange(1, 1, rows, columns).setValues(tab.rows);
      // Clear cells left from a longer or wider earlier backup.
      const lastRow = sheet.getLastRow();
      const lastColumn = sheet.getLastColumn();
      if (lastRow > rows) sheet.getRange(rows + 1, 1, lastRow - rows, lastColumn).clearContent();
      if (lastColumn > columns) sheet.getRange(1, columns + 1, rows, lastColumn - columns).clearContent();
      sheet.setFrozenRows(1);
    });
    return reply({ ok: true });
  } catch (error) {
    return reply({ ok: false, error: String(error) });
  } finally {
    lock.releaseLock();
  }
}

function sync(book, body) {
  const sheet = book.getSheetByName('Moneylah Sync') || book.insertSheet('Moneylah Sync');
  sheet.hideSheet();
  const rev = Number(sheet.getRange(1, 1).getValue()) || 0;
  if (body.action === 'pull') {
    // Nothing new since the caller's copy: answer cheaply, so frequent checks stay light.
    if (rev > 0 && Number(body.since) === rev) return reply({ ok: true, sync: true, rev: rev, same: true });
    const last = sheet.getLastRow();
    const parts = last > 1 ? sheet.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return String(r[0]).substring(1); }) : [];
    return reply({ ok: true, sync: true, rev: rev, data: parts.join('') });
  }
  // Refuse a copy made without seeing the latest one, so one phone can't overwrite another.
  if (Number(body.baseRev) !== rev) return reply({ ok: false, sync: true, conflict: true, rev: rev });
  const text = String(body.data);
  // The leading ~ stops Sheets reading a piece that starts with = as a formula.
  const size = 40000;
  const chunks = [];
  for (let i = 0; i < text.length; i += size) chunks.push(['~' + text.substring(i, i + size)]);
  sheet.clearContents();
  sheet.getRange(2, 1, chunks.length, 1).setValues(chunks);
  const next = Math.max(Date.now(), rev + 1);
  sheet.getRange(1, 1).setValue(next);
  // Also keeps a backup file in your Google Drive. Drive's version history holds earlier copies.
  let driveError = '';
  try {
    const files = DriveApp.getFilesByName('Moneylah backup.json');
    let file = null;
    // A copy in the bin is left there.
    while (files.hasNext() && !file) { const found = files.next(); if (!found.isTrashed()) file = found; }
    if (file) file.setContent(text);
    else DriveApp.createFile('Moneylah backup.json', text, 'application/json');
  } catch (error) {
    driveError = String(error);
  }
  return reply({ ok: true, sync: true, rev: next, driveError: driveError });
}

function reply(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
`;
