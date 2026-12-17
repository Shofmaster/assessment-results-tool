/**
 * Whether a tracker and AeroGap (usually fed by Avianis) have the same hours on an
 * aircraft. Every "due in" figure rests on those hours, so a wrong total makes the
 * whole list wrong while each line still looks fine.
 *
 * A due list seldom states the aircraft's total, but an item due at 4,642.0 with
 * 119.8 hours left was worked out from 4,522.2.
 */

import { parseDateOnly, type AircraftUtilizationInput } from './dueForecast';
import type { ExternalDueRow } from './dueListReconcile';
import { dueListProviderLabel, type DueListProvider } from '../services/dueListImporter';

export const TIMES_TOLERANCE_HOURS = 1;

export type TimesAircraft = AircraftUtilizationInput & { fromAvianis?: boolean };

export interface TimesMismatch {
  aircraftId: string;
  tailNumber: string;
  provider: string;
  trackerHours: number;
  aerogapHours: number;
  note: string;
}

const hr = (n: number) =>
  `${n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} hr`;

function remainingHours(text: string | undefined): number | undefined {
  const m = /(-?[\d,]*\.?\d+)\s*(?:hours?|hrs?|fh)\b/i.exec(text ?? '');
  const value = m ? Number(m[1].replace(/,/g, '')) : NaN;
  return Number.isFinite(value) ? value : undefined;
}

/**
 * The total the tracker worked from. Needs two items that agree, since a column of
 * tolerances or of component hours reads just like hours remaining.
 */
export function impliedHours(rows: ExternalDueRow[]): number | undefined {
  const totals = rows
    .map((r) => {
      const left = remainingHours(r.remainingText);
      return r.nextDueHours === undefined || left === undefined ? undefined : r.nextDueHours - left;
    })
    .filter((n): n is number => n !== undefined)
    .sort((a, b) => a - b);
  if (totals.length < 2) return undefined;
  const middle = totals[Math.floor(totals.length / 2)];
  const agree = totals.filter((t) => Math.abs(t - middle) <= 0.2).length;
  return agree >= 2 && agree > totals.length / 2 ? middle : undefined;
}

export function compareTimes(
  aircraft: TimesAircraft[],
  external: ExternalDueRow[]
): TimesMismatch[] {
  const found: TimesMismatch[] = [];
  for (const plane of aircraft) {
    const ours = plane.currentTotalTime;
    if (ours === undefined) continue;
    const mine = external.filter((r) => r.aircraftId === plane.aircraftId);
    for (const provider of new Set(mine.map((r) => r.provider))) {
      const listed = mine.filter((r) => r.provider === provider);
      // Items last seen on different days were worked out from different totals.
      const newest = listed.map((r) => r.reportAsOfDate ?? '').sort().at(-1);
      const rows = listed.filter((r) => (r.reportAsOfDate ?? '') === newest);
      const tracker =
        provider === 'generic' ? 'The tracker' : dueListProviderLabel(provider as DueListProvider);
      const us = `${plane.fromAvianis ? 'Avianis' : 'AeroGap'} has ${hr(ours)}`;
      const add = (trackerHours: number, note: string) =>
        found.push({
          aircraftId: plane.aircraftId,
          tailNumber: plane.tailNumber,
          provider,
          trackerHours,
          aerogapHours: ours,
          note,
        });

      const theirs = impliedHours(rows);
      if (theirs !== undefined && Math.abs(theirs - ours) > TIMES_TOLERANCE_HOURS) {
        const reportDate = parseDateOnly(rows[0].reportAsOfDate ?? '');
        const ourDate = parseDateOnly(plane.currentAsOfDate ?? '');
        // An older report showing fewer hours only means the aircraft has flown since.
        const flownSince = theirs < ours && reportDate && ourDate && reportDate < ourDate;
        if (!flownSince) add(theirs, `${tracker} worked from ${hr(theirs)}; ${us}.`);
        continue;
      }
      // Work cannot have been done at hours the aircraft has not reached.
      const latest = Math.max(...rows.map((r) => r.lastDoneHours ?? -Infinity));
      if (latest - ours > TIMES_TOLERANCE_HOURS)
        add(latest, `${tracker} shows work done at ${hr(latest)}; ${us}.`);
    }
  }
  return found;
}
