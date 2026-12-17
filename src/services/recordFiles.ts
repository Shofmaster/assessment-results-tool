/**
 * Reads a file exported from the shop's software and works out what it is: a
 * due list or logbook entries, from which system, and for which aircraft.
 */
import {
  autoDetectMapping,
  detectCsvImportProvider,
  detectDateOrder,
  mapRowToEntry,
  parseCSV,
  type ColumnMapping,
  type MappedEntry,
} from './csvImporter';
import {
  autoDetectDueListMapping,
  detectDueListProvider,
  mapRowToDueItem,
  normalizeTailNumber,
  rememberedColumns,
  type DueListColumnMapping,
  type DueListProvider,
  type MappedDueItem,
} from './dueListImporter';
import { logbookKey, matchDue } from '../../convex/lib/dueMatch';
import { formatDateOnly } from '../utils/dueForecast';

export interface FleetTail {
  _id: string;
  tailNumber: string;
}

export interface RecordFile {
  name: string;
  /** The day the file was made, as a first guess at how current it is. */
  asOf: string;
  headers: string[];
  rows: string[][];
  kind: 'due' | 'logbook';
  provider: DueListProvider;
  tailColumn: string | null;
  due: DueListColumnMapping;
  /** Dates are written 25/12/2026, not 12/25/2026. */
  dayFirst: boolean;
  logbook: ColumnMapping;
}

export type DueValues = Omit<MappedDueItem, 'tailNumber'> & {
  itemNumber?: string;
  nextDueLandings?: number;
};
export type DueItem = DueValues & { aircraftId: string };

const cell = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  // Excel dates carry no time zone; they are read as UTC, so print them as UTC.
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).trim();
};

async function readTable(file: File): Promise<string[][]> {
  if (/\.xls$/i.test(file.name)) {
    throw new Error('This is an older Excel file. Open it in Excel and save it as .xlsx or .csv.');
  }
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import('read-excel-file/browser');
    const sheet = await readSheet(file, { worker: false });
    return sheet.map((row) => row.map(cell)).filter((row) => row.some(Boolean));
  }
  if (!/\.(csv|tsv|txt)$/i.test(file.name)) {
    throw new Error('Use a .csv or .xlsx export.');
  }
  const { headers, rows } = parseCSV((await file.text()).replace(/^\uFEFF/, ''));
  return [headers, ...rows];
}

function understand(headers: string[]) {
  const provider = detectDueListProvider(headers);
  const due = autoDetectDueListMapping(headers, provider);
  const logbookFrom = detectCsvImportProvider(headers);
  const logbook = autoDetectMapping(headers, logbookFrom);
  const isDue = Boolean(
    due.title && (due.nextDueDate || due.nextDueHours || due.nextDueCycles || due.remainingText)
  );
  const isLogbook = Boolean(logbook.entryDate && logbook.workPerformed);
  return { provider, due, logbook, isDue, isLogbook, tailColumn: due.tailNumber };
}

export async function readRecordFile(file: File): Promise<RecordFile> {
  const table = await readTable(file);
  // Reports often open with a title and a print date before the column headings.
  let at = table.slice(0, 20).findIndex((row) => {
    const u = understand(row);
    return u.isDue || u.isLogbook;
  });
  if (at < 0) at = 0;
  const headers = (table[at] ?? []).map((h, i) => h || `Column ${i + 1}`);
  const rows = table.slice(at + 1);
  if (rows.length === 0) throw new Error('No rows were found in this file.');
  const u = understand(headers);
  // The columns may not say which system it is from, when the name or title does.
  const title = [file.name, ...table.slice(0, at).flat()].join(' ');
  const last = rememberedColumns(headers);
  const due = last?.mapping ?? u.due;
  const order = detectDateOrder(rows, headers, { ...due, ...u.logbook });
  return {
    name: file.name,
    asOf: formatDateOnly(new Date(file.lastModified || Date.now())),
    headers,
    rows,
    kind: u.isLogbook && !u.isDue ? 'logbook' : 'due',
    provider: last?.provider ?? detectDueListProvider(headers, title),
    tailColumn: last ? due.tailNumber : u.tailColumn,
    due,
    dayFirst: order.unclear ? (last?.dayFirst ?? false) : order.dayFirst,
    logbook: u.logbook,
  };
}

/** What is still needed before the file can be saved. */
export function fileProblem(file: RecordFile, pickedAircraft: string): string | null {
  if (!file.tailColumn && !pickedAircraft)
    return 'This file does not say which aircraft it is for. Choose one.';
  if (file.kind === 'due') {
    if (!file.due.title) return 'Choose the column that names each item.';
    if (!file.due.nextDueDate && !file.due.nextDueHours && !file.due.nextDueCycles)
      return 'Choose the column that says when each item is due.';
    return null;
  }
  if (!file.logbook.entryDate) return 'Choose the column with the date of each entry.';
  return file.logbook.workPerformed ? null : 'Choose the column that says what was done.';
}

interface Plan<T> {
  ready: T[];
  /** Registrations in the file that are not in this project. */
  unknownTails: string[];
  /** Rows left out because they have no description, or no aircraft. */
  skipped: number;
  /** Values that could not be read, such as an odd date. */
  warnings: string[];
}

function eachRow<T>(
  file: RecordFile,
  fleet: FleetTail[],
  pickedAircraft: string,
  read: (row: string[], aircraft: FleetTail) => { value: T | null; warnings: string[] }
): Plan<T> {
  const byTail = new Map(fleet.map((a) => [normalizeTailNumber(a.tailNumber), a]));
  const column = file.tailColumn ? file.headers.indexOf(file.tailColumn) : -1;
  const plan: Plan<T> = { ready: [], unknownTails: [], skipped: 0, warnings: [] };
  file.rows.forEach((row, i) => {
    const tail = column >= 0 ? normalizeTailNumber(row[column] ?? '') : '';
    const aircraft =
      column >= 0 ? byTail.get(tail) : fleet.find((a) => a._id === pickedAircraft);
    if (!aircraft) {
      if (tail && !plan.unknownTails.includes(tail)) plan.unknownTails.push(tail);
      if (!tail) plan.skipped += 1;
      return;
    }
    const { value, warnings } = read(row, aircraft);
    if (value) plan.ready.push(value);
    else plan.skipped += 1;
    plan.warnings.push(...warnings.map((w) => `Row ${i + 1}: ${w}`));
  });
  return plan;
}

export function planDue(file: RecordFile, fleet: FleetTail[], picked: string): Plan<DueItem> {
  const headers = ['\u0000tail', ...file.headers];
  const mapping = { ...file.due, tailNumber: '\u0000tail' };
  return eachRow(file, fleet, picked, (row, aircraft) => {
    const { item, warnings } = mapRowToDueItem(
      [aircraft.tailNumber, ...row],
      headers,
      mapping,
      file.dayFirst
    );
    if (!item) return { value: null, warnings: [] };
    const { tailNumber: _tail, ...values } = item;
    return { value: { ...values, aircraftId: aircraft._id }, warnings };
  });
}

export function planLogbook(
  file: RecordFile,
  fleet: FleetTail[],
  picked: string
): Plan<MappedEntry> {
  return eachRow(file, fleet, picked, (row, aircraft) => {
    const { entry, warnings } = mapRowToEntry(
      row,
      file.headers,
      file.logbook,
      aircraft._id,
      file.dayFirst
    );
    return { value: entry.workPerformed ? entry : null, warnings };
  });
}

export interface StoredDue extends DueValues {
  _id: string;
  aircraftId: string;
  provider: string;
  reportAsOfDate?: string;
  createdAt: string;
}

export const seenOn = (row: Pick<StoredDue, 'reportAsOfDate' | 'createdAt'>) =>
  row.reportAsOfDate ?? row.createdAt.slice(0, 10);

const WHEN = ['nextDueDate', 'nextDueHours', 'nextDueCycles', 'nextDueLandings'] as const;

/** Whether an item is now due at a different time. Hours read off a page are rounded. */
function moved(old: DueValues, now: DueValues): boolean {
  return WHEN.some((field) => {
    const [a, b] = [old[field], now[field]];
    if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) > 0.11;
    return a !== b;
  });
}

/** What saving these items would change, matched the same way the server does it. */
export function compareDue(stored: StoredDue[], items: DueItem[], provider: string, asOf: string) {
  const counts = { added: 0, changed: 0, same: 0, missing: 0, newer: 0 };
  for (const aircraftId of new Set(items.map((i) => i.aircraftId))) {
    const have = stored.filter((s) => s.aircraftId === aircraftId && s.provider === provider);
    const incoming = items.filter((i) => i.aircraftId === aircraftId);
    const matches = matchDue(have, incoming);
    incoming.forEach((item, n) => {
      const old = have[matches[n]];
      if (!old) counts.added += 1;
      else if (seenOn(old) > asOf) counts.newer += 1;
      else if (moved(old, item)) counts.changed += 1;
      else counts.same += 1;
    });
    const kept = new Set(matches);
    counts.missing += have.filter((s, i) => !kept.has(i) && seenOn(s) <= asOf).length;
  }
  return counts;
}

/** Entries the aircraft does not have yet, counting a repeat within the file once. */
export function newEntries(stored: Array<MappedEntry>, entries: MappedEntry[]): MappedEntry[] {
  const key = (e: MappedEntry) => `${e.aircraftId}|${logbookKey(e)}`;
  const have = new Set(stored.map(key));
  return entries.filter((e) => !have.has(key(e)) && have.add(key(e)));
}
