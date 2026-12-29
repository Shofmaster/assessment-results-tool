/**
 * Talks to the AeroGap browser extension, which can read the maintenance page
 * beside this window and type approved values into it. It cannot click or save.
 */
export interface CmpField {
  ref: string;
  label: string;
  type: string;
  value: string;
  maxLength?: number;
  options?: Array<{ value: string; label: string }>;
}

export interface CmpPage {
  /** Empty unless read for filling. */
  snapshotId: string;
  title: string;
  host: string;
  /** The open record's aircraft, when the page labels one. */
  aircraft: { tail: string; serial: string } | null;
  /** What the mechanic highlighted. */
  selection: string;
  fields: CmpField[];
  /** Short values that may be read but not filled. Absent from older extensions. */
  details?: Array<{ label: string; value: string }>;
  /** List rows that bear on the question asked, closest first, out of `rowsTotal`. */
  rows?: string[];
  rowsTotal?: number;
  /** The aircraft's current times, such as "Total Time: 4522.2 HRS". */
  times?: string[];
}

export interface FillItem {
  ref: string;
  value: string;
  /** What the field held when it was read; the fill is refused if it changed. */
  expect: string;
}

export interface FillResult {
  ref: string;
  ok: boolean;
  reason?: string;
}

export type Failure = {
  ok: false;
  error:
    | 'refused'
    | 'no-page'
    | 'no-access'
    | 'tail-missing'
    | 'other-tails'
    | 'failed'
    | 'unknown'
    | 'editing'
    | 'not-found'
    | 'unknown'
    | 'no-extension';
  tails?: string[];
};

type ReadReply = { ok: true; page: CmpPage } | Failure;
type FillReply = { ok: true; results: FillResult[] } | Failure;

type ChromeRuntime = {
  lastError?: unknown;
  sendMessage: (id: string, message: unknown, reply: (value: unknown) => void) => void;
};

const STORAGE_KEY = 'aerogap-side-window-ext';

/** The extension passes its id when it opens the window; signing in can drop it from the address. */
export function extensionId(): string | null {
  const given = new URLSearchParams(window.location.search).get('ext');
  if (given && /^[a-p]{32}$/.test(given)) {
    window.sessionStorage.setItem(STORAGE_KEY, given);
    return given;
  }
  return window.sessionStorage.getItem(STORAGE_KEY);
}

function send<T>(message: unknown): Promise<T | Failure> {
  return sendTo<T>(extensionId(), message);
}

export function sendTo<T>(id: string | null, message: unknown): Promise<T | Failure> {
  const runtime = (window as { chrome?: { runtime?: ChromeRuntime } }).chrome?.runtime;
  if (!runtime?.sendMessage || !id) return Promise.resolve({ ok: false, error: 'no-extension' });
  return new Promise((resolve) => {
    runtime.sendMessage(id, message, (value) => {
      if (runtime.lastError || !value) resolve({ ok: false, error: 'no-extension' });
      else resolve(value as T);
    });
  });
}

/** What AI may see of the page: highlighted text, the form, and list rows picked for the question. */
export function pageText(page: CmpPage): string {
  const filled = page.fields
    .filter((f) => f.value.trim())
    .map((f) => `${f.label}: ${f.options?.find((o) => o.value === f.value)?.label ?? f.value}`);
  const details = (page.details ?? []).map((d) => `${d.label}: ${d.value}`);
  const form = [page.selection, ...(page.times ?? []), ...details, ...filled]
    .filter(Boolean)
    .join('\n')
    .slice(0, 10_000);
  if (!page.rows?.length) return form;
  const lists = [
    `Rows from lists on the page (${page.rows.length} of ${page.rowsTotal ?? page.rows.length}, closest to the question first):`,
    ...page.rows,
  ].join('\n');
  return [form, lists].filter(Boolean).join('\n\n');
}

/**
 * What the open record is about, for searching the manuals: highlighted text, then
 * ATA, part and fault fields, then the longest text. A page with nothing written up
 * gives the list rows closest to the question instead.
 */
export function pageSearchText(page: CmpPage): string {
  const values = [
    ...page.fields.map((f) => ({
      label: f.label,
      value: (f.options?.find((o) => o.value === f.value)?.label ?? f.value).trim(),
    })),
    ...(page.details ?? []),
  ].filter((f) => f.value);
  const names = (f: { label: string }) => /\b(ata|part|p\/?n|fault|code)\b/i.test(f.label);
  const written = values
    .filter((f) => !names(f) && f.value.length >= 15 && /[a-z]{3}/i.test(f.value))
    .sort((a, b) => b.value.length - a.value.length);
  const rows = page.selection || written.length ? [] : (page.rows ?? []).slice(0, 3);
  return [
    page.selection.slice(0, 800),
    ...values.filter(names).map((f) => `${f.label}: ${f.value.slice(0, 80)}`),
    ...written.map((f) => f.value.slice(0, 800)),
    ...rows,
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 1500);
}

/** The site updates itself; an installed extension waits for a reload. Before 0.3.0 it sent no rows. */
export function isOldExtension(page: CmpPage): boolean {
  return page.rows === undefined;
}

export const OLD_EXTENSION =
  'Chrome is still running an older AeroGap extension that cannot read lists. Close this window, go to chrome://extensions, and click the round arrow on the AeroGap side window card. Then click the AeroGap button again.';

export function readCmpPage(
  options: {
    /** Also return the list rows that bear on this question. */
    question?: string;
    earlier?: string;
    /** Remember the fields for `fillCmpPage`, replacing any earlier draft's. */
    forFilling?: boolean;
  } = {}
): Promise<ReadReply> {
  return send<ReadReply>({ type: 'read', forFilling: false, ...options });
}

/** A row of a list on the page, cell by cell with its column heading. */
export interface PageRow {
  list: string;
  cells: Array<{ head: string; text: string }>;
}

export interface PageRecords {
  host: string;
  /** The aircraft the page is about, or empty when it does not say. */
  tail: string;
  times: string[];
  rows: PageRow[];
}

/** The lists and aircraft times showing on the page. These go to AeroGap's records, never to AI. */
export function readPageRecords(
  tails: string[]
): Promise<({ ok: true } & PageRecords) | Failure> {
  return send({ type: 'records', tails });
}

export type LookKind = 'search' | 'open';

export interface LookPage {
  title: string;
  aircraft: { tail: string; serial: string } | null;
  times: string[];
  rows: string[];
  /** False when nothing on the page changed, so the rows were already showing. */
  changed: boolean;
}

/** Search the maintenance software, or open a task to view it, and read what matches. */
export function lookInCmp(
  kind: LookKind,
  term: string
): Promise<{ ok: true; page: LookPage } | Failure> {
  return send({ type: 'look', kind, term });
}

/** Why a lookup gave nothing, told to the AI so it can tell the mechanic. */
export function explainNoLook(failure: Failure): string {
  switch (failure.error) {
    case 'editing':
      return 'Not looked up: an entry form is open, and moving the page could lose it. Ask the mechanic to save or close it and ask again.';
    case 'not-found':
      return 'Not looked up: that number, or a search box, is not on the page now. Ask the mechanic to go to their home page in the software.';
    case 'unknown':
      return 'Not looked up: the AeroGap extension in Chrome is out of date. Ask the mechanic to reload it at chrome://extensions, using the round arrow on its card.';
    default:
      return `Not looked up. ${explainFailure(failure)}`;
  }
}

/** Whether someone is at the computer with the maintenance page in front of them. */
export async function workingInCmp(): Promise<boolean> {
  const reply = await send<{ ok: true; working: boolean } | Failure>({ type: 'activity' });
  return reply.ok && reply.working;
}

export function fillCmpPage(args: {
  snapshotId: string;
  tail: string;
  /** Every other aircraft in the project, so a page showing two is caught. */
  otherTails: string[];
  confirmedOtherTails: boolean;
  items: FillItem[];
}): Promise<FillReply> {
  return send<FillReply>({ type: 'fill', ...args });
}

export function explainFailure(failure: Failure, tail = 'this aircraft'): string {
  switch (failure.error) {
    case 'no-page':
    case 'no-access':
      return 'Go to your maintenance software tab and click the AeroGap button there, so AeroGap may read it.';
    case 'tail-missing':
      return `That page is not for ${tail}, so nothing was filled in. Open the record for ${tail} first.`;
    case 'refused':
    case 'no-extension':
      return 'This window is not connected. Close it, then click the AeroGap button in your browser toolbar.';
    default:
      return 'Your maintenance page did not respond. Try again.';
  }
}
