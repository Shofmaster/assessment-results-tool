import { useState } from 'react';
import { useMutation } from 'convex/react';
import { toast } from 'sonner';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useQuery } from '../../hooks/useConvexQueryNoThrow';
import type { AircraftAsset } from '../../types/aircraftAsset';
import { getConvexErrorMessage } from '../../utils/convexError';
import { useConfirmDialog } from '../confirm/ConfirmDialogProvider';
import { Button, SettingsCard } from '../ui';

const list = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/**
 * Takes an aircraft off the lists. Records are never deleted: an aircraft that
 * has any is hidden and can be restored, and a second copy hands its records over.
 */
export default function RemoveAircraft({
  aircraft,
  onRemoved,
}: {
  aircraft: AircraftAsset;
  onRemoved: () => void;
}) {
  const aircraftId = aircraft._id as Id<'aircraftAssets'>;
  const info = useQuery(api.aircraftAssets.removalInfo, { aircraftId }) as
    | { kinds: string[]; twin: { _id: string; tailNumber: string } | null }
    | null
    | undefined;
  const removeAircraft = useMutation(api.aircraftAssets.remove);
  const combine = useMutation(api.aircraftAssets.combine);
  const confirmDialog = useConfirmDialog();
  const [busy, setBusy] = useState(false);
  if (!info) return null;
  const { kinds, twin } = info;
  const tail = aircraft.tailNumber;
  const kept = kinds.length > 0 || Boolean(aircraft.avianisAircraftId);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      toast.error(getConvexErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const onRemove = async () => {
    const sure = await confirmDialog({
      title: `Remove ${tail}?`,
      message: kept
        ? `${tail} comes off every list. ${kinds.length ? `Its ${list(kinds)} are kept, and you` : 'You'} can restore it from the Fleet page.`
        : `Nothing is recorded on ${tail}, so it is deleted.`,
      confirmLabel: 'Remove aircraft',
    });
    if (!sure) return;
    await run(async () => {
      await removeAircraft({ aircraftId });
      toast.success(`${tail} removed`);
      onRemoved();
    });
  };

  const onCombine = async () => {
    if (!twin) return;
    const sure = await confirmDialog({
      title: `Combine the two copies of ${tail}?`,
      message:
        'Everything recorded on the other copy moves to this one, and the other copy goes. This cannot be undone.',
      confirmLabel: 'Combine',
    });
    if (!sure) return;
    await run(async () => {
      const other = twin._id as Id<'aircraftAssets'>;
      // A long history moves in batches.
      while (!(await combine({ aircraftId: other, into: aircraftId })).done);
      toast.success(`${tail} is now one aircraft`);
    });
  };

  return (
    <SettingsCard
      title={twin ? `${tail} is listed twice` : 'Remove aircraft'}
      description={
        twin
          ? 'Its squawks and due items may be split between the two. Combine them to keep everything on one.'
          : kept
            ? 'Takes it off every list. Its records are kept, and you can restore it.'
            : 'Nothing is recorded on it yet, so it is deleted.'
      }
    >
      <Button
        variant={twin ? 'primary' : 'destructive'}
        className={`min-h-11 ${twin ? 'text-white' : ''}`}
        loading={busy}
        onClick={() => void (twin ? onCombine() : onRemove())}
      >
        {twin ? 'Combine into one' : `Remove ${tail}`}
      </Button>
    </SettingsCard>
  );
}

/** Aircraft that were removed, for putting one back. */
export function RemovedAircraft({ projectId }: { projectId: string }) {
  const removed = useQuery(api.aircraftAssets.listRemoved, {
    projectId: projectId as Id<'projects'>,
  }) as Array<{ _id: string; tailNumber: string; make?: string; model?: string }> | undefined;
  const restore = useMutation(api.aircraftAssets.restore);
  const [busy, setBusy] = useState(false);
  if (!removed?.length) return null;
  const putBack = async (id: string, tail: string) => {
    setBusy(true);
    try {
      await restore({ aircraftId: id as Id<'aircraftAssets'> });
      toast.success(`${tail} restored`);
    } catch (err) {
      toast.error(getConvexErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="rounded-xl border border-white/10 p-3">
      <summary className="cursor-pointer text-sm font-semibold text-white">
        Removed aircraft ({removed.length})
      </summary>
      <ul className="mt-2 divide-y divide-white/10">
        {removed.map((a) => (
          <li key={a._id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="min-w-0 text-white">
              {[a.tailNumber, a.make, a.model].filter(Boolean).join(' ')}
            </span>
            <Button
              variant="ghost"
              className="min-h-11 shrink-0"
              disabled={busy}
              aria-label={`Restore ${a.tailNumber}`}
              onClick={() => void putBack(a._id, a.tailNumber)}
            >
              Restore
            </Button>
          </li>
        ))}
      </ul>
    </details>
  );
}
