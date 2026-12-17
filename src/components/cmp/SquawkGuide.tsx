import { useState } from 'react';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useQuery } from '../../hooks/useConvexQueryNoThrow';
import type { ScanAircraft } from '../../services/jobScan/types';
import SquawkFlow from '../squawk/SquawkFlow';
import StartSquawk from '../squawk/StartSquawk';
import { Button } from '../ui';
import FillIn from './FillIn';

/** Work a squawk beside the maintenance software: carry one on, or start from the open page. */
export default function SquawkGuide({
  projectId,
  aircraft,
  otherTails,
  problem,
  onBusyChange,
}: {
  projectId: string;
  aircraft: ScanAircraft;
  otherTails: string[];
  /** The squawk as written on the open page, or "". */
  problem: string;
  onBusyChange: (busy: boolean) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = useQuery(
    api.squawkFlow.listOpen,
    openId
      ? 'skip'
      : {
          projectId: projectId as Id<'projects'>,
          aircraftId: aircraft._id as Id<'aircraftAssets'>,
        }
  ) as Array<{ _id: string; description: string; status: string; started: boolean }> | undefined;

  if (openId) {
    return (
      <div className="space-y-3">
        <Button variant="ghost" size="sm" className="min-h-11" onClick={() => setOpenId(null)}>
          All squawks on {aircraft.tailNumber}
        </Button>
        <SquawkFlow
          key={openId}
          id={openId}
          onBusyChange={onBusyChange}
          fillIn={(plan, onFilled) => (
            <FillIn
              key={Object.values(plan.texts).join()}
              aircraft={aircraft}
              otherTails={otherTails}
              job=""
              answer=""
              preset={plan.request}
              texts={plan.texts}
              onFilled={onFilled}
              onBusyChange={onBusyChange}
            />
          )}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Reading another record offers that record's squawk instead. */}
      <StartSquawk
        key={problem}
        projectId={projectId}
        aircraftId={aircraft._id}
        initial={problem}
        onStarted={setOpenId}
      />
      {open?.length ? (
        <section aria-label={`Open squawks on ${aircraft.tailNumber}`}>
          <h2 className="font-semibold text-white">Or carry on with one</h2>
          <ul className="mt-2 space-y-2">
            {open.map((s) => {
              const state = [s.started && 'Started', s.status === 'deferred' && 'Deferred']
                .filter(Boolean)
                .join(', ');
              return (
                <li key={s._id}>
                  <button
                    type="button"
                    onClick={() => setOpenId(s._id)}
                    className="min-h-11 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-left text-sm text-white hover:bg-white/10"
                  >
                    <span className="line-clamp-2">{s.description}</span>
                    {state ? <span className="text-white/70">{state}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
