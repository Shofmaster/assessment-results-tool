import { dueListProviderLabel, type DueListProvider } from '../services/dueListImporter';
import { addDaysIso, MONTH_DAY_YEAR, showDate } from './dates';
import { formatDateOnly } from './dueForecast';
import { ageText, isOld } from './recordAge';
import type { TimesMismatch } from './trackerTimes';

/** One thing that makes what AeroGap shows wrong or out of date, and where to put it right. */
export interface Attention {
  key: string;
  text: string;
  action: string;
  to: string;
}

export interface AttentionSources {
  avianis?: {
    configured: boolean;
    lastSyncError: string | null;
    lastSyncedAt: number | null;
    autoSyncProjectId: string | null;
  } | null;
  records?: Array<{
    _id: string;
    tailNumber: string;
    due: Array<{ provider: string; newest: string }>;
  }> | null;
  mismatches?: TimesMismatch[];
  waiting?: Array<{ _id: string; tailNumber: string; on: string; expected: string }>;
  toClose?: Array<{ _id: string; tailNumber: string; description: string; status: string }>;
  /** Training and authorizations on the roster. */
  people?: Array<{ _id: string; person: string; requirement: string; dueDate: string }>;
}

/** Automatic sync runs every 6 hours, so two missed runs mean it has stopped. */
const SYNC_LATE_MS = 13 * 60 * 60 * 1000;
const NAMED = 3;
const PEOPLE_SOON_DAYS = 30;

const short = (text: string) => (text.length > 60 ? `${text.slice(0, 57).trimEnd()}…` : text);

/** Most serious first: wrong figures, then missing ones, then old ones. */
export function attentionList(from: AttentionSources, now = new Date()): Attention[] {
  const list: Attention[] = [];
  for (const m of from.mismatches ?? []) {
    list.push({
      key: `hours-${m.aircraftId}-${m.provider}`,
      text: `${m.tailNumber}: hours do not match, so due times may be wrong. ${m.note}`,
      action: 'Update records',
      to: '/records',
    });
  }

  const { avianis } = from;
  const late =
    avianis?.autoSyncProjectId &&
    avianis.lastSyncedAt &&
    now.getTime() - avianis.lastSyncedAt > SYNC_LATE_MS;
  if (avianis?.configured && (avianis.lastSyncError || late)) {
    list.push({
      key: 'avianis',
      text: avianis.lastSyncError
        ? `The last Avianis sync had a problem. ${avianis.lastSyncError}`
        : 'Avianis has not synced by itself for over 12 hours.',
      action: 'Open Avianis settings',
      to: '/settings#integrations',
    });
  }

  const today = formatDateOnly(now);
  const people = (from.people ?? []).filter((p) => p.dueDate <= addDaysIso(today, PEOPLE_SOON_DAYS));
  for (const lapsed of [true, false]) {
    const rows = people.filter((p) => p.dueDate < today === lapsed);
    if (rows.length > NAMED) {
      const count = new Set(rows.map((p) => p.person)).size;
      list.push({
        key: `people-${lapsed}`,
        text: `${rows.length} training or authorization items for ${count} ${count === 1 ? 'person' : 'people'} ${
          lapsed ? 'are past due' : `are due in the next ${PEOPLE_SOON_DAYS} days`
        }.`,
        action: 'Open roster',
        to: '/roster',
      });
      continue;
    }
    for (const p of rows) {
      const when = p.dueDate === today ? 'today' : showDate(p.dueDate, MONTH_DAY_YEAR);
      list.push({
        key: `person-${p._id}`,
        text: `${p.person}: ${short(p.requirement)} ${lapsed ? 'was' : 'is'} due ${when}.`,
        action: 'Open roster',
        to: '/roster',
      });
    }
  }
  for (const s of from.waiting ?? []) {
    if (!s.expected || s.expected > today) continue;
    const day = s.expected === today ? 'today' : showDate(s.expected, MONTH_DAY_YEAR);
    list.push({
      key: `waiting-${s._id}`,
      text: `${s.tailNumber}: ${short(s.on)} ${s.expected === today ? 'is' : 'was'} expected ${day}.`,
      action: 'Open squawk',
      to: `/squawk/${s._id}`,
    });
  }

  for (const s of from.toClose ?? []) {
    list.push({
      key: `close-${s._id}`,
      text: `${s.tailNumber}: “${short(s.description)}” is finished here but still ${s.status} in Avianis.`,
      action: 'See write-up',
      to: `/squawk/${s._id}`,
    });
  }

  const old = (from.records ?? []).flatMap((a) =>
    a.due.filter((d) => isOld(d.newest, now)).map((d) => ({ tailNumber: a.tailNumber, ...d }))
  );
  if (old.length > NAMED) {
    const planes = new Set(old.map((d) => d.tailNumber)).size;
    list.push({
      key: 'old',
      text: `Due lists for ${planes} aircraft have not been checked for over a week.`,
      action: 'Update records',
      to: '/records',
    });
  } else {
    for (const d of old) {
      const system =
        d.provider === 'generic' ? '' : `${dueListProviderLabel(d.provider as DueListProvider)} `;
      list.push({
        key: `old-${d.tailNumber}-${d.provider}`,
        text: `${d.tailNumber}: ${system}due list last checked ${ageText(d.newest, now)}.`,
        action: 'Update records',
        to: '/records',
      });
    }
  }
  return list;
}
