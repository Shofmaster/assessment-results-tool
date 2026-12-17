/**
 * Due-list report importer (CAMP / Veryon / generic CSV).
 *
 * Customers export the due-list report from their maintenance tracker and
 * upload it here. Reuses the RFC-4180 parser and date normaliser from
 * csvImporter.ts; this module owns the due-list column vocabulary, provider
 * detection, and row mapping (including tail-number normalization). Header
 * signatures are best-effort and pinned in tests — detection failure degrades
 * to manual column mapping, never a hard error.
 */

import { normaliseDate } from './csvImporter';

export type DueListField =
  | 'tailNumber'
  | 'title'
  | 'ataChapter'
  | 'intervalText'
  | 'lastDoneDate'
  | 'lastDoneHours'
  | 'lastDoneCycles'
  | 'nextDueDate'
  | 'nextDueHours'
  | 'nextDueCycles'
  | 'remainingText';

export type DueListColumnMapping = Record<DueListField, string | null>;
export type DueListProvider = 'generic' | keyof typeof PROVIDERS;

/**
 * Each tracker's import is kept apart, so importing one does not replace another's.
 * Only CAMP and Veryon have known column names; the rest go by the shared names below,
 * and a mapping put right by hand is remembered for the next file.
 */
const PROVIDERS = {
  camp: 'CAMP',
  veryon: 'Veryon',
  traxxall: 'Traxxall',
  corridor: 'CORRIDOR',
} as const;

/** Other names the same systems go by. MyCMP is Gulfstream's CAMP; Flightdocs is now Veryon. */
const ALSO_CALLED: Record<string, keyof typeof PROVIDERS> = { mycmp: 'camp', flightdocs: 'veryon' };

export const DUE_LIST_PROVIDERS = Object.keys(PROVIDERS) as Array<keyof typeof PROVIDERS>;

export interface MappedDueItem {
  /** Normalized registration, e.g. "N123AB" (uppercase, separators stripped). */
  tailNumber: string;
  title: string;
  ataChapter?: string;
  intervalText?: string;
  lastDoneDate?: string;
  lastDoneHours?: number;
  lastDoneCycles?: number;
  nextDueDate?: string;
  nextDueHours?: number;
  nextDueCycles?: number;
  remainingText?: string;
}

export interface DueItemPreviewRow {
  mapped: MappedDueItem | null;
  raw: Record<string, string>;
  rowNum: number;
  warnings: string[];
}

const DUE_FIELD_PATTERNS: Record<DueListField, string[]> = {
  tailNumber: [
    'tail number', 'tail', 'aircraft', 'registration', 'reg', 'ac reg', 'a/c reg',
    'aircraft registration', 'tail no', 'registration number', 'ac', 'a/c',
    'registration no', 'reg no', 'registration mark', 'acft', 'acft reg', 'aircraft reg',
  ],
  title: [
    'task description', 'item description', 'description', 'task', 'item',
    'requirement', 'event', 'maintenance item', 'due item', 'task name', 'item name',
    'task title', 'title', 'inspection',
  ],
  ataChapter: ['ata', 'ata chapter', 'chapter', 'ata/item', 'ata code'],
  intervalText: ['interval', 'frequency', 'schedule', 'recurrence', 'period'],
  lastDoneDate: [
    'last done date', 'last done', 'compliance date', 'last complied date',
    'last complied with', 'c/w date', 'last c/w date', 'completed date', 'last completed',
  ],
  lastDoneHours: [
    'last done hours', 'compliance hours', 'c/w hours', 'last c/w hours',
    'last done time', 'completed hours',
  ],
  lastDoneCycles: [
    'last done cycles', 'compliance cycles', 'c/w cycles', 'c/w landings',
    'last done landings', 'completed cycles',
  ],
  nextDueDate: [
    'due date', 'next due date', 'next due', 'due', 'estimated due date',
    'projected due date', 'date due', 'next due calendar', 'due calendar', 'calendar due',
  ],
  nextDueHours: [
    'due hours', 'due at hours', 'next due hours', 'due time', 'hours due',
    'estimated due hours', 'due hrs', 'next due hrs', 'hrs due', 'due fh', 'next due fh',
    'due at', 'due flight hours', 'next due flight hours', 'next due time',
  ],
  nextDueCycles: [
    'due cycles', 'due landings', 'next due cycles', 'cycles due', 'landings due',
    'estimated due cycles', 'next due landings', 'due fc', 'next due fc', 'due ldg', 'due ldgs',
    'next due ldg', 'due afl',
  ],
  remainingText: [
    'time remaining', 'remaining', 'days remaining', 'hours remaining',
    'remaining time', 'time to go', 'tolerance', 'remaining hours', 'remaining hrs',
    'hrs remaining', 'remaining days', 'remains',
  ],
};

const DUE_PROVIDER_PRESETS: Record<'camp' | 'veryon', Partial<Record<DueListField, string[]>>> = {
  camp: {
    tailNumber: ['aircraft', 'tail number', 'registration'],
    title: ['task description', 'description', 'requirement'],
    ataChapter: ['ata', 'ata/item', 'chapter'],
    lastDoneDate: ['compliance date', 'c/w date', 'last done date'],
    lastDoneHours: ['compliance hours', 'c/w hours'],
    nextDueDate: ['due date', 'next due date'],
    nextDueHours: ['due hours', 'due hrs'],
    nextDueCycles: ['due landings', 'due cycles'],
    remainingText: ['time remaining', 'tolerance'],
  },
  veryon: {
    tailNumber: ['aircraft', 'registration', 'tail'],
    title: ['item', 'description', 'item description', 'task name'],
    ataChapter: ['ata code', 'ata'],
    lastDoneDate: ['last complied with', 'last complied date', 'completed date'],
    nextDueDate: ['estimated due date', 'due date', 'next due'],
    nextDueHours: ['estimated due hours', 'due hours'],
    nextDueCycles: ['estimated due cycles', 'due cycles'],
    remainingText: ['remaining', 'time to go'],
  },
};

function normalizeHeader(value: string): string {
  // "Due (Hrs)", "Tail #" and "Reg. No." are the same names with decoration.
  return value.toLowerCase().replace(/[\s_()[\].:#-]+/g, ' ').trim();
}

/** "N-123AB" / "n123ab " → "N123AB". Strips separators, uppercases. */
export function normalizeTailNumber(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function detectDueListProvider(headers: string[], fileName = ''): DueListProvider {
  // "traxxall_due.csv", but not "campaign.csv".
  const words = fileName.toLowerCase().split(/[^a-z]+/);
  for (const word of words) {
    const named = ALSO_CALLED[word] ?? DUE_LIST_PROVIDERS.find((p) => p === word);
    if (named) return named;
  }
  const normalized = new Set(headers.map(normalizeHeader));
  const scoreProvider = (provider: 'camp' | 'veryon'): number => {
    let score = 0;
    for (const patterns of Object.values(DUE_PROVIDER_PRESETS[provider])) {
      for (const pattern of patterns ?? []) {
        if (normalized.has(normalizeHeader(pattern))) {
          score += 1;
          break;
        }
      }
    }
    return score;
  };
  const scores: Array<{ provider: 'camp' | 'veryon'; score: number }> = [
    { provider: 'camp', score: scoreProvider('camp') },
    { provider: 'veryon', score: scoreProvider('veryon') },
  ];
  const best = scores.sort((a, b) => b.score - a.score)[0];
  return best.score >= 4 ? best.provider : 'generic';
}

export function dueListProviderLabel(provider: DueListProvider): string {
  return provider === 'generic' ? 'Other tracker' : (PROVIDERS[provider] ?? 'Tracker');
}

export function autoDetectDueListMapping(
  headers: string[],
  provider: DueListProvider = 'generic',
): DueListColumnMapping {
  const mapping: DueListColumnMapping = {
    tailNumber: null,
    title: null,
    ataChapter: null,
    intervalText: null,
    lastDoneDate: null,
    lastDoneHours: null,
    lastDoneCycles: null,
    nextDueDate: null,
    nextDueHours: null,
    nextDueCycles: null,
    remainingText: null,
  };
  const normalizedHeaders = headers.map(normalizeHeader);
  const preset =
    provider === 'camp' || provider === 'veryon' ? DUE_PROVIDER_PRESETS[provider] : undefined;
  const used = new Set<string>();

  for (const field of Object.keys(DUE_FIELD_PATTERNS) as DueListField[]) {
    const patterns = [...(preset?.[field] ?? []), ...DUE_FIELD_PATTERNS[field]];
    for (const pattern of patterns) {
      const target = normalizeHeader(pattern);
      const idx = normalizedHeaders.findIndex((h, i) => h === target && !used.has(headers[i]));
      if (idx >= 0) {
        mapping[field] = headers[idx];
        used.add(headers[idx]);
        break;
      }
    }
  }
  return mapping;
}

/** A usable mapping needs a tail, a title, and at least one due signal. */
export function dueListMappingIssues(mapping: DueListColumnMapping): string[] {
  const issues: string[] = [];
  if (!mapping.tailNumber) issues.push('No tail-number column mapped.');
  if (!mapping.title) issues.push('No item/task description column mapped.');
  if (!mapping.nextDueDate && !mapping.nextDueHours && !mapping.nextDueCycles) {
    issues.push('No due date / due hours / due cycles column mapped.');
  }
  return issues;
}

const DATE_FIELDS = ['lastDoneDate', 'nextDueDate'] as const;

/**
 * Whether a file writes 25/12/2026 or 12/25/2026. One date cannot say (03/04/2026 is
 * both), but one day above 12 anywhere settles it for the whole file. `unclear` means
 * nothing settled it, so the person has to look.
 */
export function detectDateOrder(
  rows: string[][],
  headers: string[],
  mapping: DueListColumnMapping,
): { dayFirst: boolean; unclear: boolean } {
  let day = false;
  let month = false;
  let either = false;
  const columns = DATE_FIELDS.map((f) => headers.indexOf(mapping[f] ?? '')).filter((i) => i >= 0);
  for (const row of rows) {
    for (const i of columns) {
      const m = (row[i] ?? '').trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](?:\d{4}|\d{2})\b/);
      if (!m) continue;
      if (Number(m[1]) > 12) day = true;
      else if (Number(m[2]) > 12) month = true;
      else if (m[1] !== m[2]) either = true;
    }
  }
  return { dayFirst: day && !month, unclear: either && day === month };
}

function parseNumber(raw: string): number | undefined {
  if (!raw) return undefined;
  // Hours and minutes: "4642:30".
  const clock = raw.replace(/[,\s]/g, '').match(/^(\d+):([0-5]\d)$/);
  if (clock) return Math.round((Number(clock[1]) + Number(clock[2]) / 60) * 100) / 100;
  // "4,642.0 HRS" and "1800 AFL" are counts; "30 days" in an hours column is not.
  const cleaned = raw
    .replace(/[,\s]/g, '')
    .replace(/(?<=\d)(hours?|hrs?|fh|afl|landings?|ldgs?|cycles?|cyc|fc)\.?$/i, '');
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : undefined;
}

/** "119.8" under "Hours Remaining" means nothing once it has left its column. */
function withUnit(text: string, header: string | null): string | undefined {
  if (!text) return undefined;
  const unit = /\b(hours?|hrs?|days?|cycles?|landings?)\b/i.exec(header ?? '')?.[0];
  return unit && /^-?[\d,.]+$/.test(text) ? `${text} ${unit.toLowerCase()}` : text;
}

export function mapRowToDueItem(
  row: string[],
  headers: string[],
  mapping: DueListColumnMapping,
  dayFirst = false,
): { item: MappedDueItem | null; warnings: string[] } {
  const warnings: string[] = [];
  const col = (field: DueListField): string => {
    const name = mapping[field];
    if (!name) return '';
    const idx = headers.indexOf(name);
    return idx >= 0 ? (row[idx] ?? '').trim() : '';
  };

  const tailRaw = col('tailNumber');
  const tailNumber = normalizeTailNumber(tailRaw);
  const title = col('title');
  if (!tailNumber || !title) {
    warnings.push(!tailNumber ? 'Missing tail number' : 'Missing item description');
    return { item: null, warnings };
  }

  const parseDateField = (field: DueListField): string | undefined => {
    const raw = col(field);
    if (!raw) return undefined;
    const normalised = normaliseDate(raw, dayFirst);
    if (!normalised) warnings.push(`Unrecognized date "${raw}" in ${field}`);
    return normalised ?? undefined;
  };
  const parseNumberField = (field: DueListField): number | undefined => {
    const raw = col(field);
    if (!raw) return undefined;
    const value = parseNumber(raw);
    if (value === undefined) warnings.push(`Non-numeric "${raw}" in ${field}`);
    return value;
  };

  const item: MappedDueItem = {
    tailNumber,
    title,
    ataChapter: col('ataChapter') || undefined,
    intervalText: col('intervalText') || undefined,
    lastDoneDate: parseDateField('lastDoneDate'),
    lastDoneHours: parseNumberField('lastDoneHours'),
    lastDoneCycles: parseNumberField('lastDoneCycles'),
    nextDueDate: parseDateField('nextDueDate'),
    nextDueHours: parseNumberField('nextDueHours'),
    nextDueCycles: parseNumberField('nextDueCycles'),
    remainingText: withUnit(col('remainingText'), mapping.remainingText),
  };

  if (!item.nextDueDate && item.nextDueHours === undefined && item.nextDueCycles === undefined) {
    warnings.push('Row has no due date, due hours, or due cycles');
  }
  return { item, warnings };
}

export function buildDueListPreview(
  rows: string[][],
  headers: string[],
  mapping: DueListColumnMapping,
  dayFirst = false,
): DueItemPreviewRow[] {
  return rows.map((row, i) => {
    const { item, warnings } = mapRowToDueItem(row, headers, mapping, dayFirst);
    const raw: Record<string, string> = {};
    headers.forEach((h, idx) => {
      raw[h] = row[idx] ?? '';
    });
    return { mapped: item, raw, rowNum: i + 2, warnings }; // +2: 1-based + header row
  });
}

// ── Remembered column choices ───────────────────────────────────────────────

const REMEMBERED = 'aerogap-due-list-columns';
type Remembered = { provider: DueListProvider; mapping: DueListColumnMapping; dayFirst: boolean };
const keyOf = (headers: string[]) => headers.map(normalizeHeader).join('|');
const readAll = (): Array<[string, Remembered]> => {
  try {
    const saved = JSON.parse(localStorage.getItem(REMEMBERED) ?? '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
};

/** How the last file with these same columns was imported on this computer. */
export function rememberedColumns(headers: string[]): Remembered | null {
  return readAll().find(([key]) => key === keyOf(headers))?.[1] ?? null;
}

export function rememberColumns(headers: string[], choice: Remembered): void {
  const key = keyOf(headers);
  try {
    const all = [[key, choice] as const, ...readAll().filter(([k]) => k !== key)].slice(0, 20);
    localStorage.setItem(REMEMBERED, JSON.stringify(all));
  } catch {
    // Storage is full or blocked: the next import just starts from the guess again.
  }
}
