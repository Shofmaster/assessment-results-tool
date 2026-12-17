import { useEffect, useMemo, useState } from 'react';
import { useMutation } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useQuery } from '../../hooks/useConvexQueryNoThrow';
import { readPageRecords, type PageRecords } from '../../services/cmp/bridge';
import { pageProvider, parseTimes, readDueRows } from '../../services/cmp/pageRecords';
import { normalizeTailNumber } from '../../services/dueListImporter';
import { compareDue, seenOn, type StoredDue } from '../../services/recordFiles';
import { formatDateOnly } from '../../utils/dueForecast';
import type { AircraftRecords } from '../records/RecordsPage';
import { useRun } from '../squawk/flowHelpers';
import { Problem } from '../squawk/flowUi';
import { Button } from '../ui';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const total = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });

/**
 * Offers to bring AeroGap's due items and times for this aircraft up to date
 * from the page just read. Shows nothing when the page has neither.
 */
export default function SavePageRecords({
  projectId,
  aircraft,
  otherTails,
}: {
  projectId: string;
  aircraft: { _id: string; tailNumber: string };
  otherTails: string[];
}) {
  const [page, setPage] = useState<PageRecords | null>(null);
  const [done, setDone] = useState(false);
  const { busy, error, run } = useRun();
  const saveDue = useMutation(api.externalDueItems.save);
  const setTimes = useMutation(api.records.setTimes);

  const tail = aircraft.tailNumber;
  const tails = [tail, ...otherTails].join('\n');
  useEffect(() => {
    let gone = false;
    void readPageRecords(tails.split('\n')).then((reply) => {
      // An extension from before 0.6.0 cannot do this, so nothing is offered.
      if (gone || !reply.ok) return;
      if (normalizeTailNumber(reply.tail) === normalizeTailNumber(tail)) setPage(reply);
    });
    return () => {
      gone = true;
    };
  }, [tail, tails]);

  const args = page ? { projectId: projectId as Id<'projects'> } : 'skip';
  const stored = useQuery(api.externalDueItems.listByProject, args) as StoredDue[] | undefined;
  const records = useQuery(api.records.status, args) as AircraftRecords[] | undefined;

  const today = formatDateOnly(new Date());
  const found = useMemo(() => {
    if (!page) return null;
    const times = parseTimes(page.times, today);
    return {
      times,
      provider: pageProvider(page.host),
      items: readDueRows(page.rows, tail, times, new Date()).map((item) => ({
        ...item,
        aircraftId: aircraft._id,
      })),
    };
  }, [page, tail, today, aircraft._id]);

  if (!found || !stored || !records) return null;
  const { items, times, provider } = found;
  const mine = records.find((r) => r._id === aircraft._id);
  const had = mine?.times;

  const changes = compareDue(stored, items, provider, today);
  const seenToday = stored.filter(
    (s) => s.aircraftId === aircraft._id && s.provider === provider && seenOn(s) >= today
  ).length;
  const dueToSave = changes.added + changes.changed > 0 || seenToday < changes.same;
  const shown = (['hours', 'landings', 'cycles'] as const).filter((k) => times[k] !== undefined);
  const newTimes =
    had !== undefined &&
    !mine?.synced &&
    // One date covers all the times, so landings alone must not make old hours look current.
    (times.hours !== undefined || had.hours === null) &&
    (!had.asOf || had.asOf <= times.asOf) &&
    shown.some((k) => had[k] !== times[k]);

  if (!dueToSave && !newTimes) {
    return done ? (
      <p role="status" className="shrink-0 px-3 pt-3 text-sm text-white/80">
        AeroGap&rsquo;s records for {tail} are up to date with this page.
      </p>
    ) : null;
  }

  const save = () =>
    run(async () => {
      if (newTimes) {
        await setTimes({ aircraftId: aircraft._id as Id<'aircraftAssets'>, ...times });
      }
      if (dueToSave) {
        await saveDue({
          projectId: projectId as Id<'projects'>,
          provider,
          asOf: today,
          // A page may show only part of the list, so nothing is removed for not being on it.
          complete: false,
          items: items.map((i) => ({ ...i, aircraftId: i.aircraftId as Id<'aircraftAssets'> })),
        });
      }
      setDone(true);
    });

  const news = [
    changes.added && `${changes.added} new`,
    changes.changed && `${changes.changed} changed`,
  ].filter(Boolean);
  const timeNames = { hours: 'hours', landings: 'landings', cycles: 'cycles' };

  return (
    <section
      aria-label="Update AeroGap's records"
      className="mx-3 mt-3 shrink-0 space-y-2 rounded-xl border border-white/15 bg-white/5 p-3"
    >
      <div className="space-y-1 text-sm text-white">
        {dueToSave ? (
          <p>
            {plural(items.length, 'due item')} for {tail} on this page:{' '}
            {news.length ? news.join(', ') : 'same as before'}.
          </p>
        ) : null}
        {newTimes ? (
          <p>
            Times: {shown.map((k) => `${total(times[k]!)} ${timeNames[k]}`).join(', ')}.
            {had.hours !== null && times.hours !== undefined
              ? ` AeroGap has ${total(had.hours)} hours.`
              : ''}
          </p>
        ) : null}
      </div>
      <Button
        variant="secondary"
        className="min-h-11 w-full"
        disabled={busy}
        onClick={() => void save()}
      >
        {busy ? 'Updating…' : 'Update AeroGap’s records'}
      </Button>
      <Problem>{error}</Problem>
    </section>
  );
}
