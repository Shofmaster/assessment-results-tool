import { useState } from 'react';
import { useMutation } from 'convex/react';
import { FiCheck } from 'react-icons/fi';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { MONTH_DAY_YEAR, shortTime, showDate } from '../../utils/dates';
import { writeUpText, type Flow } from '../../services/squawkFlow';
import { Button } from '../ui';
import CheckStep from './CheckStep';
import FixStep from './FixStep';
import { quiet, useRun } from './flowHelpers';
import { Problem } from './flowUi';
import WaitingOn from './WaitingOn';
import { useSquawkFlow } from './useSquawkFlow';
import WriteUpStep, { type FillInSlot } from './WriteUpStep';

const STEPS = ['Check', 'Fix', 'Write up'] as const;

const leftOffAt = (flow: Flow) =>
  flow.writeUp ? 2 : flow.found || flow.done || flow.outcome || flow.parts?.length ? 1 : 0;

/**
 * One squawk from first look to finished write-up. Every step can be done out
 * of order or by hand. AI suggests and words; it never records work as done.
 */
export default function SquawkFlow({
  id,
  fillIn,
  onBusyChange,
}: {
  id: string;
  fillIn?: FillInSlot;
  onBusyChange?: (busy: boolean) => void;
}) {
  const state = useSquawkFlow(id);
  const { squawk, flow, saveError, unsaved } = state;
  const reopen = useMutation(api.squawkFlow.reopen);
  const [chosen, setChosen] = useState<number | null>(null);
  // Where it was when it opened; typing must not move the mechanic along.
  const [opened, setOpened] = useState<number | null>(null);
  const { busy, error, run } = useRun();
  if (squawk && opened === null) setOpened(leftOffAt(flow));

  if (squawk === undefined) return <p className={quiet}>Loading…</p>;
  if (squawk === null) return <p className="text-white">This squawk is no longer here.</p>;

  const heading = (
    <div>
      <p className="text-sm font-semibold text-white">
        {[squawk.aircraft.tailNumber, squawk.ataChapter && `ATA ${squawk.ataChapter}`]
          .filter(Boolean)
          .join(', ')}
      </p>
      <p className="whitespace-pre-line leading-6 text-white">{squawk.description}</p>
      {squawk.otherPerson ? (
        <p className={quiet}>
          Last worked by {squawk.otherPerson.name}, {shortTime(squawk.otherPerson.at)}
        </p>
      ) : null}
    </div>
  );

  if (squawk.flow?.finishedAt) {
    return (
      <div className="space-y-4">
        {heading}
        <p role="status" className="flex items-center gap-2 font-semibold text-white">
          <FiCheck aria-hidden /> Finished {new Date(squawk.flow.finishedAt).toLocaleDateString()}
        </p>
        {squawk.flow.outcome === 'deferred' && squawk.flow.deferral ? (
          <p className="text-white">
            Deferred under {squawk.flow.deferral.item}
            {squawk.flow.deferral.category ? `, category ${squawk.flow.deferral.category}` : ''}.{' '}
            {squawk.flow.deferral.expires
              ? `Expires ${showDate(squawk.flow.deferral.expires, MONTH_DAY_YEAR)}.`
              : 'No expiry date.'}
          </p>
        ) : null}
        {squawk.flow.writeUp ? (
          <p className="whitespace-pre-line rounded-xl border border-white/10 bg-white/5 p-3 leading-6 text-white">
            {writeUpText(squawk.flow.writeUp)}
          </p>
        ) : null}
        <p className={quiet}>Save and sign it in your maintenance software if you have not yet.</p>
        <Button
          variant="ghost"
          className="min-h-11"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await reopen({ discrepancyId: id as Id<'aircraftDiscrepancies'> });
            })
          }
        >
          Reopen
        </Button>
        <Problem>{error}</Problem>
      </div>
    );
  }

  const step = chosen ?? opened ?? 0;
  return (
    <div className="space-y-4">
      {heading}
      <WaitingOn state={state} />
      <nav aria-label="Steps" className="flex gap-1 rounded-xl bg-white/5 p-1">
        {STEPS.map((label, i) => (
          <button
            key={label}
            type="button"
            aria-current={step === i ? 'step' : undefined}
            onClick={() => setChosen(i)}
            className={`min-h-11 flex-1 rounded-lg px-2 text-sm font-semibold text-white ${step === i ? 'bg-white/20' : 'hover:bg-white/10'}`}
          >
            {i + 1}. {label}
          </button>
        ))}
      </nav>

      {/* All stay mounted, so a slow suggestion is not lost by looking at another step. */}
      <div className={step === 0 ? undefined : 'hidden'}>
        <CheckStep squawk={squawk} state={state} onBusyChange={onBusyChange} />
      </div>
      <div className={step === 1 ? undefined : 'hidden'}>
        <FixStep state={state} />
      </div>
      <div className={step === 2 ? undefined : 'hidden'}>
        <WriteUpStep squawk={squawk} state={state} fillIn={fillIn} onBusyChange={onBusyChange} />
      </div>

      <div className="flex min-h-11 items-center justify-between gap-3">
        <p role="status" className={quiet}>
          {saveError ? '' : unsaved ? 'Saving…' : squawk.flow ? 'Saved' : ''}
        </p>
        {step < 2 ? (
          <Button variant="secondary" className="min-h-11" onClick={() => setChosen(step + 1)}>
            Next: {STEPS[step + 1]}
          </Button>
        ) : null}
      </div>
      {saveError ? (
        <div className="flex flex-wrap items-center gap-3">
          <Problem>Not saved. {saveError}</Problem>
          <Button
            variant="ghost"
            className="min-h-11"
            onClick={() => void state.flush().catch(() => {})}
          >
            Try again
          </Button>
        </div>
      ) : null}
    </div>
  );
}
