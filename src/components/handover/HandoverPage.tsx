import { useState } from 'react';
import { useMutation } from 'convex/react';
import { toast } from 'sonner';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useQuery } from '../../hooks/useConvexQueryNoThrow';
import { useAppStore } from '../../store/appStore';
import { handoverText, type Handover, type HandoverLine } from '../../utils/handover';
import { area, quiet, useRun } from '../squawk/flowHelpers';
import { Labeled } from '../squawk/flowUi';
import { Button, GlassCard, PageHeader, ProjectGate } from '../ui';
import HandoverCard, { HandoverLines } from './HandoverCard';

const HOURS = [8, 12, 24, 72];
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

/** `/handover`: leave the next shift what was worked and what they should know. */
export default function HandoverPage() {
  const projectId = useAppStore((s) => s.activeProjectId);
  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 p-4 sm:p-6 lg:p-8">
      <PageHeader
        variant="compact"
        title="Shift handover"
        subtitle="The next person sees this on their home screen until they mark it read."
        className="!mb-0"
      />
      {projectId ? (
        <>
          <NewHandover key={projectId} projectId={projectId} />
          <Earlier projectId={projectId} />
        </>
      ) : (
        <ProjectGate hint="Choose one from the menu first, so the handover reaches the right shop." />
      )}
    </div>
  );
}

function NewHandover({ projectId }: { projectId: string }) {
  const project = projectId as Id<'projects'>;
  const [hours, setHours] = useState(12);
  const [since, setSince] = useState(() => hoursAgo(12));
  const [note, setNote] = useState('');
  const [leftOut, setLeftOut] = useState<string[]>([]);
  const lines = useQuery(api.handovers.draft, { projectId: project, since }) as
    | HandoverLine[]
    | undefined;
  const add = useMutation(api.handovers.add);
  const { busy, error, run } = useRun();
  const kept = (lines ?? []).filter((l) => !leftOut.includes(l.squawkId));

  return (
    <GlassCard padding="sm" className="space-y-4">
      <Labeled label="What should the next person know?">
        <textarea
          value={note}
          maxLength={4000}
          rows={4}
          placeholder="Parts on order, tooling left on an aircraft, who to call"
          onChange={(e) => setNote(e.target.value)}
          className={area}
        />
      </Labeled>
      <Labeled label="Squawks from the last">
        <select
          value={hours}
          onChange={(e) => {
            const next = Number(e.target.value);
            setHours(next);
            setSince(hoursAgo(next));
          }}
          className={`${area} min-h-11`}
        >
          {HOURS.map((h) => (
            <option key={h} value={h}>
              {h === 72 ? '3 days' : `${h} hours`}
            </option>
          ))}
        </select>
      </Labeled>
      {!lines ? (
        <p className={quiet}>Loading squawks…</p>
      ) : lines.length === 0 ? (
        <p className={quiet}>
          No squawks were added, worked or finished. You can still leave a note.
        </p>
      ) : (
        <>
          <p className={quiet}>Untick any the next shift does not need.</p>
          <HandoverLines
            lines={lines}
            aside={(line) => (
              <input
                type="checkbox"
                aria-label={`Include ${line.tailNumber}: ${line.text}`}
                checked={!leftOut.includes(line.squawkId)}
                onChange={() =>
                  setLeftOut((ids) =>
                    ids.includes(line.squawkId)
                      ? ids.filter((id) => id !== line.squawkId)
                      : [...ids, line.squawkId]
                  )
                }
                className="mt-0.5 size-5 shrink-0"
              />
            )}
          />
        </>
      )}
      {error ? (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      ) : null}
      <Button
        className="min-h-11 w-full"
        disabled={busy || !lines || (!note.trim() && kept.length === 0)}
        onClick={() =>
          void run(async () => {
            await add({
              projectId: project,
              since,
              note,
              leaveOut: leftOut as Id<'aircraftDiscrepancies'>[],
            });
            setNote('');
            setLeftOut([]);
            toast.success('Handover left for the next shift.');
          })
        }
      >
        {busy ? 'Saving…' : 'Leave this handover'}
      </Button>
    </GlassCard>
  );
}

function Earlier({ projectId }: { projectId: string }) {
  const list = useQuery(api.handovers.list, { projectId: projectId as Id<'projects'> }) as
    | Handover[]
    | undefined;
  const remove = useMutation(api.handovers.remove);
  const [deleting, setDeleting] = useState<string | null>(null);
  const { busy, error, run } = useRun();
  if (!list?.length) return null;

  const copy = async (handover: Handover) => {
    try {
      await navigator.clipboard.writeText(handoverText(handover));
      toast.success('Copied.');
    } catch {
      toast.error('Could not copy. Select the text instead.');
    }
  };

  return (
    <section aria-labelledby="earlier-title" className="space-y-3">
      <h2 id="earlier-title" className="font-semibold text-white">
        Recent handovers
      </h2>
      {error ? (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      ) : null}
      {list.map((h) => (
        <HandoverCard key={h._id} handover={h}>
          <Button variant="secondary" className="min-h-11" onClick={() => void copy(h)}>
            Copy as text
          </Button>
          {!h.mine ? null : deleting === h._id ? (
            <>
              <Button
                variant="secondary"
                className="min-h-11"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await remove({ handoverId: h._id as Id<'handovers'> });
                    setDeleting(null);
                  })
                }
              >
                Delete for everyone
              </Button>
              <Button variant="ghost" className="min-h-11" onClick={() => setDeleting(null)}>
                Keep it
              </Button>
            </>
          ) : (
            <Button variant="ghost" className="min-h-11" onClick={() => setDeleting(h._id)}>
              Delete
            </Button>
          )}
        </HandoverCard>
      ))}
    </section>
  );
}
