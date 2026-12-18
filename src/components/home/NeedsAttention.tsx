import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { FiAlertTriangle } from 'react-icons/fi';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useQuery } from '../../hooks/useConvexQueryNoThrow';
import { attentionList, type AttentionSources } from '../../utils/attention';
import type { ExternalDueRow } from '../../utils/dueListReconcile';
import { compareTimes, type TimesAircraft } from '../../utils/trackerTimes';
import { GlassCard } from '../ui';

const SHOWN = 4;

/** What would make the rest of the home screen wrong. Shows nothing when all is well. */
export default function NeedsAttention({ projectId }: { projectId: string }) {
  const project = { projectId: projectId as Id<'projects'> };
  const avianis = useQuery(api.avianisIntegration.getStatus, {});
  const records = useQuery(api.records.status, project);
  const due = useQuery(api.dueForecast.sourcesForProject, project);
  const day = useQuery(api.shopHome.today, project);
  const [all, setAll] = useState(false);

  const list = useMemo(
    () =>
      attentionList({
        avianis: avianis as AttentionSources['avianis'],
        records: records as AttentionSources['records'],
        mismatches: due
          ? compareTimes(
              due.aircraft as TimesAircraft[],
              (due.externalItems ?? []) as ExternalDueRow[]
            )
          : [],
        waiting: day?.waiting as AttentionSources['waiting'],
        toClose: day?.toClose as AttentionSources['toClose'],
        people: day?.people,
      }),
    [avianis, records, due, day]
  );
  if (list.length === 0) return null;

  return (
    <GlassCard padding="sm" className="!border-amber-400/60">
      <h2 className="mb-1 flex items-center gap-2 font-semibold text-white">
        <FiAlertTriangle className="shrink-0 text-amber-300" aria-hidden />
        Needs attention
      </h2>
      <ul className="divide-y divide-white/10">
        {(all ? list : list.slice(0, SHOWN)).map((item) => (
          <li
            key={item.key}
            className="flex flex-col gap-x-4 py-2 sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="min-w-0 break-words text-sm text-white">{item.text}</span>
            <Link
              to={item.to}
              className="inline-flex min-h-9 shrink-0 items-center text-sm text-sky-lighter underline underline-offset-2"
            >
              {item.action}
            </Link>
          </li>
        ))}
      </ul>
      {list.length > SHOWN ? (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="min-h-9 text-sm text-white underline underline-offset-2"
        >
          {all ? 'Show fewer' : `Show ${list.length - SHOWN} more`}
        </button>
      ) : null}
    </GlassCard>
  );
}
