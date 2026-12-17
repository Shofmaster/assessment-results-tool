import { useMutation } from 'convex/react';
import { FiCheck } from 'react-icons/fi';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useQuery } from '../../hooks/useConvexQueryNoThrow';
import type { Handover } from '../../utils/handover';
import { useRun } from '../squawk/flowHelpers';
import { Button } from '../ui';
import HandoverCard from './HandoverCard';

/** What the last shift left for this person. Shows nothing once it has all been read. */
export default function UnreadHandovers({ projectId }: { projectId: string }) {
  const unread = useQuery(api.handovers.unread, { projectId: projectId as Id<'projects'> }) as
    | Handover[]
    | undefined;
  const markRead = useMutation(api.handovers.markRead);
  const { busy, error, run } = useRun();
  if (!unread?.length) return null;
  return (
    <section aria-labelledby="handover-title" className="space-y-3">
      <h2 id="handover-title" className="font-semibold text-white">
        Shift handover
      </h2>
      {unread.map((h) => (
        <HandoverCard key={h._id} handover={h}>
          <Button
            variant="secondary"
            className="min-h-11"
            icon={<FiCheck aria-hidden />}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await markRead({ handoverId: h._id as Id<'handovers'> });
              })
            }
          >
            Mark as read
          </Button>
        </HandoverCard>
      ))}
      {error ? (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      ) : null}
    </section>
  );
}
