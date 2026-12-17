import { recurringWork } from '../../convex/lib/recurringWork';
import {
  getLogbookEntryTypeLabel,
  type LogbookEntry,
  type AircraftComponent,
} from '../types/logbook';
import { addDaysIso, addMonthsIso, todayIso } from './dates';
import { daysBetween } from './logbookUtils';

export type DueStatus = 'overdue' | 'due_soon' | 'ok' | 'unknown';
export type DueCategory =
  | 'AD'
  | 'SB'
  | 'Inspection'
  | 'Regulatory Check'
  | 'Component Life'
  | 'Other';

export interface DueItem {
  id: string;
  title: string;
  category: DueCategory;
  referenceNumber?: string;
  lastPerformedDate?: string;
  lastPerformedTT?: number;
  /** Calendar due date (ISO string) */
  dueDate?: string;
  /** Aircraft TT at which this item is due */
  dueAtHours?: number;
  hoursRemaining?: number;
  daysRemaining?: number;
  status: DueStatus;
  sourceEntryId?: string;
  sourceComponentId?: string;
  notes?: string;
}

const INSPECTION_LABELS: Record<string, string> = {
  annual: 'Annual Inspection',
  '100_hour': '100-Hour Inspection',
  progressive: 'Progressive Inspection',
  condition: 'Condition Inspection',
  phase: 'Phase Inspection',
  ica: 'ICA Inspection',
  conformity: 'Conformity Inspection',
  pre_purchase: 'Pre-Purchase Inspection',
};

interface DueTarget {
  dueDate?: string;
  dueAtHours?: number;
}

/** True when `entry` is dated later than `existing` (or there is no existing entry). */
function isLaterEntry(entry: LogbookEntry, existing: LogbookEntry | undefined): boolean {
  return !existing || (entry.entryDate ?? '') > (existing.entryDate ?? '');
}

/** Project the next due date / hours from a recurrence interval counted from `entry`. */
function dueFromRecurrence(entry: LogbookEntry, interval: number, unit: string): DueTarget {
  if (unit === 'calendar_months' && entry.entryDate) {
    return { dueDate: addMonthsIso(entry.entryDate, interval) };
  }
  if (unit === 'calendar_days' && entry.entryDate) {
    return { dueDate: addDaysIso(entry.entryDate, interval) };
  }
  if (unit === 'hours' && entry.totalTimeAtEntry !== undefined) {
    return { dueAtHours: entry.totalTimeAtEntry + interval };
  }
  return {};
}

function computeDueStatus(
  item: Omit<DueItem, 'status'>,
  today: string,
  currentTT: number
): DueStatus {
  let hoursBased = false;
  let dateBased = false;

  if (item.dueAtHours !== undefined) {
    hoursBased = true;
    const rem = item.dueAtHours - currentTT;
    if (rem < 0) return 'overdue';
    if (rem <= 50) return 'due_soon';
  }
  if (item.dueDate) {
    dateBased = true;
    const days = daysBetween(today, item.dueDate);
    if (days < 0) return 'overdue';
    if (days <= 30) return 'due_soon';
  }
  if (!hoursBased && !dateBased) return 'unknown';
  return 'ok';
}

/** What is due on one aircraft, worked out from its logbook and its installed parts. */
export function buildDueItems(
  entries: LogbookEntry[],
  components: AircraftComponent[],
  currentTT: number,
  today = todayIso()
): DueItem[] {
  const items: DueItem[] = [];

  const pushItem = (partial: Omit<DueItem, 'status'>) => {
    items.push({ ...partial, status: computeDueStatus(partial, today, currentTT) });
  };
  const timingFields = ({ dueDate, dueAtHours }: DueTarget) => ({
    dueDate,
    dueAtHours,
    hoursRemaining: dueAtHours !== undefined ? dueAtHours - currentTT : undefined,
    daysRemaining: dueDate ? daysBetween(today, dueDate) : undefined,
  });

  // ── 1 and 2. Inspections and required checks, from the last time each was done ──
  const work = recurringWork(entries);
  for (const { entry, inspectionType, regulatoryBasis, nextDueDate, interval, unit } of work) {
    if (!inspectionType && !regulatoryBasis) continue;
    const target = nextDueDate
      ? { dueDate: nextDueDate }
      : interval && unit
        ? dueFromRecurrence(entry, interval, unit)
        : {};
    pushItem({
      ...(inspectionType
        ? {
            id: `insp-${inspectionType}`,
            title: INSPECTION_LABELS[inspectionType] ?? 'Inspection',
            category: 'Inspection' as const,
          }
        : {
            id: `regcheck-${regulatoryBasis}`,
            title: `${regulatoryBasis} Check`,
            category: 'Regulatory Check' as const,
            referenceNumber: `14 CFR §${regulatoryBasis}`,
          }),
      lastPerformedDate: entry.entryDate,
      lastPerformedTT: entry.totalTimeAtEntry,
      ...timingFields(target),
      sourceEntryId: entry._id,
    });
  }

  // ── 3. Recurring AD compliance: deduplicate by adNumber ─────────────────
  type AdDetail = NonNullable<LogbookEntry['adComplianceDetails']>[number];
  const latestAdEntry = new Map<string, { entry: LogbookEntry; detail: AdDetail }>();
  const bare = (number: string) => number.replace(/^(?:AD|SB)\s+/i, '');
  for (const e of entries) {
    for (const ad of e.adComplianceDetails ?? []) {
      const number = bare(ad.adNumber);
      // A terminating action ends the repeats, so it counts as the latest too.
      if (!['recurring', 'terminating_action'].includes(ad.complianceMethod ?? '')) continue;
      if (isLaterEntry(e, latestAdEntry.get(number)?.entry)) {
        latestAdEntry.set(number, { entry: e, detail: ad });
      }
    }
  }
  for (const [adNumber, { entry, detail }] of latestAdEntry) {
    if (detail.complianceMethod === 'terminating_action') continue;
    // nextDueHint is free text — use as notes; also try to parse as a date
    const hintDate = detail.nextDueHint?.match(/\d{4}-\d{2}-\d{2}/)?.[0];
    let target: DueTarget = {};
    if (hintDate) {
      target = { dueDate: hintDate };
    } else if (detail.recurrenceInterval && detail.recurrenceUnit) {
      target = dueFromRecurrence(entry, detail.recurrenceInterval, detail.recurrenceUnit);
    }

    pushItem({
      id: `ad-${adNumber}`,
      title: `AD ${adNumber}`,
      category: 'AD',
      referenceNumber: adNumber,
      lastPerformedDate: entry.entryDate,
      lastPerformedTT: entry.totalTimeAtEntry,
      ...timingFields(target),
      sourceEntryId: entry._id,
      notes: detail.nextDueHint,
    });
  }

  // ── 4. Recurring SB compliance: deduplicate by sbNumber ─────────────────
  type SbDetail = NonNullable<LogbookEntry['sbComplianceDetails']>[number];
  const latestSbEntry = new Map<string, { entry: LogbookEntry; detail: SbDetail }>();
  for (const e of entries) {
    for (const sb of e.sbComplianceDetails ?? []) {
      if (!sb.recurrenceInterval) continue;
      if (isLaterEntry(e, latestSbEntry.get(bare(sb.sbNumber))?.entry)) {
        latestSbEntry.set(bare(sb.sbNumber), { entry: e, detail: sb });
      }
    }
  }
  for (const [sbNumber, { entry, detail }] of latestSbEntry) {
    const target =
      detail.recurrenceInterval && detail.recurrenceUnit
        ? dueFromRecurrence(entry, detail.recurrenceInterval, detail.recurrenceUnit)
        : {};

    pushItem({
      id: `sb-${sbNumber}`,
      title: `SB ${sbNumber}`,
      category: 'SB',
      referenceNumber: sbNumber,
      lastPerformedDate: entry.entryDate,
      lastPerformedTT: entry.totalTimeAtEntry,
      ...timingFields(target),
      sourceEntryId: entry._id,
    });
  }

  // ── 5. Anything else that says when it is due again ─────
  for (const { entry: e, inspectionType, regulatoryBasis, nextDueDate, interval, unit } of work) {
    if (inspectionType || regulatoryBasis) continue;
    if (e.adComplianceDetails?.some((ad) => ad.complianceMethod === 'recurring')) continue;
    if (e.sbComplianceDetails?.some((sb) => sb.recurrenceInterval)) continue;
    const target = nextDueDate
      ? { dueDate: nextDueDate }
      : interval && unit
        ? dueFromRecurrence(e, interval, unit)
        : {};
    if (!target.dueDate && target.dueAtHours === undefined) continue;

    pushItem({
      id: `entry-due-${e._id}`,
      title: e.workPerformed?.slice(0, 60) ?? getLogbookEntryTypeLabel(e.entryType),
      category:
        e.entryType === 'ad_compliance' ? 'AD' : e.entryType === 'sb_compliance' ? 'SB' : 'Other',
      lastPerformedDate: e.entryDate,
      lastPerformedTT: e.totalTimeAtEntry,
      ...timingFields(target),
      sourceEntryId: e._id,
    });
  }

  // ── 6. Life-limited components ───────────────────────────────────────────
  for (const comp of components) {
    if (!comp.isLifeLimited || !comp.lifeLimit) continue;
    if (comp.lifeLimitUnit !== 'hours') {
      // Non-hour life limits — show as unknown (manual check)
      items.push({
        id: `comp-${comp._id}`,
        title: comp.description,
        category: 'Component Life',
        referenceNumber: comp.partNumber,
        lastPerformedDate: comp.installDate,
        dueAtHours: undefined,
        status: 'unknown',
        sourceComponentId: comp._id,
        notes: `Life limit: ${comp.lifeLimit} ${comp.lifeLimitUnit ?? 'units'} — manual check required`,
      });
      continue;
    }
    const tsnAtInstall = comp.tsnAtInstall ?? 0;
    const timeAtInstall = comp.aircraftTimeAtInstall ?? 0;
    const usedSinceInstall = Math.max(0, currentTT - timeAtInstall);
    const currentTSN = tsnAtInstall + usedSinceInstall;
    const hoursRemaining = comp.lifeLimit - currentTSN;
    const dueAtHours = currentTT + hoursRemaining;

    pushItem({
      id: `comp-${comp._id}`,
      title: comp.description,
      category: 'Component Life',
      referenceNumber: `P/N ${comp.partNumber}${comp.serialNumber ? ` S/N ${comp.serialNumber}` : ''}`,
      lastPerformedDate: comp.installDate,
      lastPerformedTT: comp.aircraftTimeAtInstall,
      dueAtHours,
      hoursRemaining,
      sourceComponentId: comp._id,
      notes: `Life limit: ${comp.lifeLimit} hrs · Current TSN: ${currentTSN.toFixed(1)} hrs`,
    });
  }

  return items;
}
