import {
  bucketize,
  daysBetween,
  dueInText,
  forecastProject,
  parseDateOnly,
  type AircraftRates,
  type AircraftUtilizationInput,
  type DueBucket,
  type DueForecastInput,
  type DueForecastItem,
  type DueForecastSummary,
} from './dueForecast';
import { reconcileDueLists, type ExternalDueRow, type ReconcileSummary } from './dueListReconcile';

/** What `dueForecast.sourcesForProject` returns. */
export interface DueSources {
  aircraft: AircraftUtilizationInput[];
  scheduleItems: unknown[];
  recurringEntries: unknown[];
  components: unknown[];
  deferrals?: unknown[];
  externalItems?: ExternalDueRow[];
}

/** One thing that is due: AeroGap's own forecast, or an item from the shop's tracking system. */
export interface DueRow {
  key: string;
  title: string;
  tailNumber?: string;
  days: number;
  bucket: Exclude<DueBucket, 'unforecastable'>;
  dueText: string;
  source: DueForecastItem['source'] | 'tracker';
  /** The tracking system that lists it, or agrees with the forecast. */
  provider?: string;
  /** The day that system last showed it. */
  asOf?: string;
  itemNumber?: string;
  native?: DueForecastItem;
  stale: boolean;
}

export interface DueOverview {
  summary: DueForecastSummary;
  reconcile: ReconcileSummary | null;
  /** Everything with a known place in time, soonest first. */
  rows: DueRow[];
  /** Tracker items that cannot be placed in time, which must not vanish unmentioned. */
  undated: Array<ExternalDueRow & { tailNumber?: string; leftText: string }>;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** When a tracker item is due: whichever of its limits comes first. */
function trackerDue(
  item: ExternalDueRow,
  rates: AircraftRates | undefined,
  today: Date
): { days?: number; text: string } {
  const found: Array<{ days: number; text: string }> = [];
  const leftTexts: string[] = [];
  const date = item.nextDueDate ? parseDateOnly(item.nextDueDate) : null;
  if (date) {
    const days = daysBetween(today, date);
    const text =
      days < 0
        ? `overdue by ${plural(-days, 'day')}`
        : days === 0
          ? 'due today'
          : `due in ${plural(days, 'day')}`;
    found.push({ days, text });
  }
  for (const [limit, unit, label] of [
    [item.nextDueHours, 'hours', 'hr'],
    [item.nextDueCycles, 'cycles', 'cyc'],
    [item.nextDueLandings, 'landings', 'ldg'],
  ] as const) {
    const now = rates?.currentTotals[unit];
    if (limit === undefined || now === undefined) continue;
    const left = limit - now;
    const perDay = rates?.[unit]?.perDay;
    if (left < 0) {
      // Past its limit whatever the aircraft flies, so no daily rate is needed to say so.
      found.push({
        days: Math.min(-1, perDay ? Math.floor(left / perDay) : -1),
        text: `overdue by ${Math.round(-left * 10) / 10} ${label}`,
      });
    } else {
      const text = `${Math.round(left * 10) / 10} ${label} left`;
      if (perDay) found.push({ days: Math.floor(left / perDay), text });
      else leftTexts.push(text);
    }
  }
  // Without the aircraft's daily use there is no date, but what is left is still worth showing.
  return (
    found.sort((a, b) => a.days - b.days)[0] ?? {
      text: leftTexts.join(', ') || (item.remainingText ? `${item.remainingText} left` : 'no due date given'),
    }
  );
}

/** Joins AeroGap's forecast with the shop's tracking system into one list of what is due. */
export function dueOverview(sources: DueSources, today: Date): DueOverview {
  const inputs = [
    ...sources.scheduleItems,
    ...sources.recurringEntries,
    ...sources.components,
    ...(sources.deferrals ?? []),
  ] as DueForecastInput[];
  const summary = forecastProject(sources.aircraft, inputs, today);
  const external = sources.externalItems ?? [];
  const reconcile = external.length
    ? reconcileDueLists(
        // Trackers list scheduled work, so a deferral missing from one is not a mismatch.
        summary.items.filter(
          (i) => i.aircraftId && i.bucket !== 'unforecastable' && i.source !== 'deferral'
        ),
        external,
        summary.rates
      )
    : null;
  const agrees = new Map(
    (reconcile?.pairs ?? [])
      .filter((p) => p.status === 'agrees' && p.native)
      .map((p) => [p.native, p.external])
  );

  const rows: DueRow[] = [];
  for (const item of summary.items) {
    if (item.bucket === 'unforecastable' || item.days === undefined) continue;
    const tracker = agrees.get(item);
    rows.push({
      key: `${item.source}-${item.sourceId}`,
      title: item.title,
      tailNumber: item.tailNumber,
      days: item.days,
      bucket: item.bucket,
      dueText: dueInText(item),
      source: item.source,
      provider: tracker?.provider,
      asOf: tracker?.reportAsOfDate,
      itemNumber: tracker?.itemNumber,
      native: item,
      stale: item.stale,
    });
  }

  const undated: DueOverview['undated'] = [];
  const rates = new Map(summary.rates.map((r) => [r.aircraftId, r]));
  for (const { status, external: item } of reconcile?.pairs ?? []) {
    if (status !== 'only_external' || !item) continue;
    const aircraft = rates.get(item.aircraftId);
    const due = trackerDue(item, aircraft, today);
    if (due.days === undefined) {
      undated.push({ ...item, tailNumber: aircraft?.tailNumber, leftText: due.text });
      continue;
    }
    rows.push({
      key: `external-${item.sourceId}`,
      title: item.title,
      tailNumber: aircraft?.tailNumber,
      days: due.days,
      bucket: bucketize(due.days),
      dueText: due.text,
      source: 'tracker',
      provider: item.provider,
      asOf: item.reportAsOfDate,
      itemNumber: item.itemNumber,
      stale: false,
    });
  }
  rows.sort((a, b) => a.days - b.days);
  return { summary, reconcile, rows, undated };
}
