/**
 * Works out what comes round again from logbook entries: the latest time each
 * recurring job was done, and when it is next due. Used by the server for Home
 * and the calendar, and by the Due List, so they always agree.
 */

export interface WorkEntry {
  aircraftId: string;
  rawText: string;
  entryDate?: string;
  workPerformed?: string;
  entryType?: string;
  inspectionType?: string;
  regulatoryBasis?: string;
  adReferences?: string[];
  sbReferences?: string[];
  adComplianceDetails?: Array<{ complianceMethod?: string }>;
  nextDueDate?: string;
  recurrenceInterval?: number;
  recurrenceUnit?: string;
}

export interface RecurringWork<E> {
  entry: E;
  inspectionType?: string;
  regulatoryBasis?: string;
  /** Only ever a whole day, YYYY-MM-DD. */
  nextDueDate?: string;
  interval?: number;
  unit?: string;
}

const months = (interval: number) => ({ interval, unit: 'calendar_months' });
/** How often the rules ask for it, when the entry does not say. */
const USUAL: Record<string, { interval: number; unit: string }> = {
  annual: months(12),
  condition: months(12),
  '100_hour': { interval: 100, unit: 'hours' },
  '91.411': months(24),
  '91.413': months(24),
  '91.207': months(12),
};

/** "100_hour" as people say it: "100-hour inspection". */
export const inspectionTitle = (type: string): string => {
  const words = type === '100_hour' ? '100-hour' : type.replace(/_/g, ' ');
  return `${words[0].toUpperCase()}${words.slice(1)} inspection`;
};

export function inferInspectionType(text: string) {
  if (/\bannual\s*(?:inspection|insp)\b/i.test(text)) return 'annual';
  if (/\b100[\s-]*(?:hr|hour)\s*(?:inspection|insp)\b/i.test(text)) return '100_hour';
  if (/\bprogressive\s*(?:inspection|insp)\b/i.test(text)) return 'progressive';
  if (/\bcondition\s*(?:inspection|insp)\b/i.test(text)) return 'condition';
  if (/\bphase\s*\d+\s*(?:inspection|insp)\b/i.test(text)) return 'phase';
  if (/\b(?:ICA|continued\s*airworthiness)\s*(?:inspection|insp)\b/i.test(text)) return 'ica';
  if (/\bconformity\s*(?:inspection|insp)\b/i.test(text)) return 'conformity';
  if (/\bpre[\s-]*purchase\s*(?:inspection|insp|eval)\b/i.test(text)) return 'pre_purchase';
  return undefined;
}

/** The regulation a required check was done under. */
export function inferRegulatoryBasis(text: string): string | undefined {
  const named = text.match(/\b91\.(?:413|411|207|409|417|403)\b/)?.[0];
  if (named) return named;
  if (/\btransponder\s*(?:check|test|certification|inspect)/i.test(text)) return '91.413';
  if (
    /\baltimeter\s*(?:and\s*)?(?:static\s*)?(?:system\s*)?(?:check|test|certification)/i.test(text)
  )
    return '91.411';
  if (/\bpitot[\s-]*static\s*(?:check|test|certification)/i.test(text)) return '91.411';
  if (/\bELT\s*(?:check|test|inspect|battery|certification)/i.test(text)) return '91.207';
  if (/\bADS[\s-]*B\s*(?:check|compliance|certif)/i.test(text)) return '91.225';
  if (/\bRVSM\s*(?:check|compliance|certif)/i.test(text)) return '91.180';
  return undefined;
}

const squash = (text: string) => text.toLowerCase().replace(/[^a-z]/g, '');

function describe<E extends WorkEntry>(entry: E): RecurringWork<E> & { job: string } {
  const text = `${entry.workPerformed ?? ''} ${entry.rawText}`;
  const inspectionType =
    entry.inspectionType ??
    (entry.entryType === 'inspection' ? inferInspectionType(text) : undefined);
  const regulatoryBasis =
    entry.entryType === 'regulatory_check'
      ? (entry.regulatoryBasis ?? inferRegulatoryBasis(text))
      : undefined;
  const refs = [...(entry.adReferences ?? []), ...(entry.sbReferences ?? [])];
  const stated = (entry.recurrenceInterval ?? 0) > 0 && entry.recurrenceUnit;
  return {
    entry,
    inspectionType,
    regulatoryBasis,
    nextDueDate: /^\d{4}-\d{2}-\d{2}$/.test(entry.nextDueDate ?? '')
      ? entry.nextDueDate
      : undefined,
    ...(stated
      ? { interval: entry.recurrenceInterval, unit: entry.recurrenceUnit }
      : USUAL[inspectionType ?? regulatoryBasis ?? '']),
    job:
      inspectionType ??
      regulatoryBasis ??
      (refs.length
        ? refs
            .map((ref) => ref.toLowerCase().replace(/[^a-z0-9]/g, ''))
            .sort()
            .join()
        : squash(entry.workPerformed || entry.rawText)),
  };
}

/**
 * The latest entry for each job on each aircraft. An older annual is not
 * overdue once there is a newer one. An annual also counts as a 100-hour
 * inspection, as 14 CFR 91.409(b) allows.
 */
export function recurringWork<E extends WorkEntry>(entries: E[]): RecurringWork<E>[] {
  const latest = new Map<string, ReturnType<typeof describe<E>>>();
  const keep = (item: ReturnType<typeof describe<E>>) => {
    const key = `${item.entry.aircraftId}|${item.job}`;
    const other = latest.get(key);
    if (!other || (item.entry.entryDate ?? '') > (other.entry.entryDate ?? '')) {
      latest.set(key, item);
    }
  };
  // Another mention of an AD or a job does not restart its clock or stop it. Only
  // an entry that gives the next due, or closes the AD for good, does.
  const all = entries
    .map(describe)
    .filter(
      (i) =>
        i.inspectionType ||
        i.regulatoryBasis ||
        i.nextDueDate ||
        i.unit ||
        i.entry.adComplianceDetails?.some((ad) => ad.complianceMethod === 'terminating_action')
    );
  all.forEach(keep);
  const hundred = new Set(
    all.filter((i) => i.inspectionType === '100_hour').map((i) => i.entry.aircraftId)
  );
  for (const item of all) {
    if (item.inspectionType !== 'annual' || !hundred.has(item.entry.aircraftId)) continue;
    keep({
      ...item,
      ...USUAL['100_hour'],
      inspectionType: '100_hour',
      nextDueDate: undefined,
      job: '100_hour',
    });
  }
  return [...latest.values()].map(({ job: _job, ...item }) => item);
}
