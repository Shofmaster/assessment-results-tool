/**
 * Turns the due list and aircraft times showing in the maintenance software
 * into AeroGap records. Plain rules only: none of this is sent to AI.
 */
import { normaliseDate } from '../csvImporter';
import {
  autoDetectDueListMapping,
  mapRowToDueItem,
  normalizeTailNumber,
  type DueListProvider,
} from '../dueListImporter';
import type { DueValues } from '../recordFiles';
import { formatDateOnly } from '../../utils/dueForecast';
import type { PageRow } from './bridge';

export interface AircraftTimes {
  hours?: number;
  cycles?: number;
  landings?: number;
  asOf: string;
}

/** Work lists can carry a due date too, but their rows are not tracked maintenance. */
const NOT_DUE_LIST = /discrepanc|squawk|work ?orders?|deferr/i;
const TAIL = 'Tail Number';

export function pageProvider(host: string): DueListProvider {
  // MyCMP is Gulfstream's CAMP.
  if (/(^|\.)(campsystems\.com|mygulfstream\.com)$/i.test(host)) return 'camp';
  if (/(^|\.)(veryon|flightdocs)\.com$/i.test(host)) return 'veryon';
  return 'generic';
}

/** "Total Time: 4522.2 HRS" and the like. A log date says when they were true. */
export function parseTimes(lines: string[], today: string): AircraftTimes {
  const times: AircraftTimes = { asOf: today };
  for (const line of lines) {
    const at = line.indexOf(':');
    const label = line.slice(0, at).toLowerCase();
    const value = line.slice(at + 1).trim();
    if (label === 'log date') {
      const date = normaliseDate(value);
      if (date && date <= today) times.asOf = date;
      continue;
    }
    const number = Number(/^([\d,]+(?:\.\d+)?)(?![\d:.])/.exec(value)?.[1].replace(/,/g, ''));
    if (!Number.isFinite(number) || value === '') continue;
    if (/^(total time|airframe)/.test(label)) times.hours = number;
    else if (/landings$/.test(label)) times.landings = number;
    else if (/cycles$/.test(label)) times.cycles = number;
  }
  return times;
}

/** "119.8 HRS (+50 HRS)" is 119.8 hours left; what is in brackets is the tolerance. */
function remaining(text: string, times: AircraftTimes, today: Date): DueValues | null {
  const due: Partial<DueValues> = {};
  let any = false;
  const PART =
    /([-−]?\s*[\d,]*\.?\d+)\s*(hours?|hrs?|hr|h|days?|dys?|d|landings?|ldgs?|afl|cycles?|cycs?|cyc|months?|mos?)\b/gi;
  for (const [, amount, unit] of text.replace(/\([^)]*\)/g, ' ').matchAll(PART)) {
    const left = Number(amount.replace(/[,\s]/g, '').replace('−', '-'));
    if (!Number.isFinite(left)) continue;
    any = true;
    const at = (total?: number) =>
      total === undefined ? undefined : Math.round((total + left) * 10) / 10;
    if (/^h/i.test(unit)) due.nextDueHours = at(times.hours);
    else if (/^(l|afl)/i.test(unit)) due.nextDueLandings = at(times.landings);
    else if (/^c/i.test(unit)) due.nextDueCycles = at(times.cycles);
    // Months are rounded, so they give no date; the text itself is kept.
    else if (/^d/i.test(unit))
      due.nextDueDate = formatDateOnly(
        new Date(today.getFullYear(), today.getMonth(), today.getDate() + left)
      );
  }
  return any ? (due as DueValues) : null;
}

export function readDueRows(
  rows: PageRow[],
  tail: string,
  times: AircraftTimes,
  today: Date
): DueValues[] {
  const items = new Map<string, DueValues>();
  for (const { list, cells } of rows) {
    if (NOT_DUE_LIST.test(list)) continue;
    const headers = [TAIL, ...cells.map((c) => c.head)];
    const others = autoDetectDueListMapping(headers.slice(1)).tailNumber;
    const named = cells.find((c) => c.head === others && others)?.text;
    // A row naming another aircraft, such as in a fleet-wide list, is not this one's.
    if (named && normalizeTailNumber(named) !== normalizeTailNumber(tail)) continue;

    const mapping = { ...autoDetectDueListMapping(headers.slice(1)), tailNumber: TAIL };
    const { item } = mapRowToDueItem([tail, ...cells.map((c) => c.text)], headers, mapping);
    if (!item) continue;
    const { tailNumber: _tail, ataChapter: number, ...values } = item;
    const left = values.remainingText ? remaining(values.remainingText, times, today) : null;
    if (!left && !values.nextDueDate && !values.nextDueHours && !values.nextDueCycles) continue;

    const itemNumber = number?.replace(/\s*\(.*$/, '').trim() || undefined;
    const due: DueValues = {
      ...values,
      // A due date or hours shown on the page outranks one worked out from what is left.
      nextDueDate: values.nextDueDate ?? left?.nextDueDate,
      nextDueHours: values.nextDueHours ?? left?.nextDueHours,
      nextDueCycles: values.nextDueCycles ?? left?.nextDueCycles,
      nextDueLandings: left?.nextDueLandings,
      itemNumber,
      ataChapter: /^\d{2}/.exec(itemNumber ?? '')?.[0],
    };
    const key = `${itemNumber ?? ''}|${due.title.toLowerCase()}`;
    if (!items.has(key)) items.set(key, due);
  }
  return [...items.values()];
}
