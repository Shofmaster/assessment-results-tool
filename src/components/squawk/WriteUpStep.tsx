import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation } from 'convex/react';
import { FiAlertTriangle, FiCheck, FiCopy } from 'react-icons/fi';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useIsLogbookEnabled } from '../../hooks/useConvexData';
import { ClaudeRequestCancelledError } from '../../services/claudeProxy';
import {
  draftWriteUp,
  fillPlan,
  fingerprint,
  notRecorded,
  recordText,
  writeUpText,
  type FillPlan,
  type WriteUp,
} from '../../services/squawkFlow';
import { useConfirmDialog } from '../confirm/ConfirmDialogProvider';
import { Button } from '../ui';
import { area, quiet, useRun } from './flowHelpers';
import { Labeled, Problem } from './flowUi';
import type { LoadedSquawk, SquawkFlowState } from './useSquawkFlow';

export type FillInSlot = (plan: FillPlan, onFilled: () => void) => ReactNode;

/** Today where the mechanic is, as YYYY-MM-DD. */
function localDay(): string {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n) => String(n).padStart(2, '0'))
    .join('-');
}

const typed = (w: WriteUp | undefined) => `${w?.discrepancy ?? ''}\n${w?.correctiveAction ?? ''}`;

/** Words the entry, points out anything the mechanic did not record, and hands it over. */
export default function WriteUpStep({
  squawk,
  state,
  fillIn,
  onBusyChange,
}: {
  squawk: LoadedSquawk;
  state: SquawkFlowState;
  /** In the side window: types the write-up into the open maintenance page. */
  fillIn?: FillInSlot;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { flow, change, flush } = state;
  const finish = useMutation(api.squawkFlow.finish);
  const logbookOn = useIsLogbookEnabled();
  const confirmDialog = useConfirmDialog();
  const [logbookDraft, setLogbookDraft] = useState(false);
  const [copied, setCopied] = useState('');
  const [filling, setFilling] = useState<FillPlan | null>(null);
  const [filled, setFilled] = useState(false);
  const [note, setNote] = useState('');
  const wording = useRun(onBusyChange);
  const finishing = useRun(onBusyChange);
  const busy = wording.busy || finishing.busy;
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);

  const record = recordText(squawk, flow);
  const { writeUp } = flow;
  const ready = Boolean(writeUp?.correctiveAction.trim());
  const nothingRecorded =
    !flow.found?.trim() && !flow.done?.trim() && !flow.checks?.some((c) => c.done);
  const stale = Boolean(writeUp?.basis && writeUp.basis !== fingerprint(record));
  const unbacked = writeUp
    ? notRecorded(`${writeUp.discrepancy}\n${writeUp.correctiveAction}`, record)
    : [];

  const edit = (patch: Partial<WriteUp>) => {
    setCopied('');
    setFilling(null);
    change({
      writeUp: {
        discrepancy: squawk.description,
        correctiveAction: '',
        missing: [],
        basis: '',
        ...writeUp,
        ...patch,
      },
    });
  };

  const word = async () => {
    if (
      ready &&
      !(await confirmDialog({
        title: 'Word it again?',
        message: 'This replaces the write-up, including your changes to it.',
        confirmLabel: 'Word it again',
      }))
    ) {
      return;
    }
    setNote('');
    await wording.run(async () => {
      const asked = new AbortController();
      stop.current = asked;
      let next: WriteUp;
      try {
        next = await draftWriteUp(squawk, flow, asked.signal);
      } catch (err) {
        if (err instanceof ClaudeRequestCancelledError) return;
        throw err;
      }
      change((latest) => {
        // They can type while this runs, and what they typed wins.
        if (typed(latest.writeUp) !== typed(writeUp)) {
          setNote('You wrote this while it was being worded, so yours was kept.');
          return {};
        }
        setFilling(null);
        setCopied('');
        return { writeUp: next };
      });
    });
  };

  const finishIt = () =>
    finishing.run(async () => {
      await flush();
      await finish({
        discrepancyId: squawk._id as Id<'aircraftDiscrepancies'>,
        logbookDraft,
        today: localDay(),
      });
    });

  // One main button at a time: word it, then enter it, then finish.
  const main = !ready || stale ? 'word' : fillIn && !(filling && filled) ? 'fill' : 'finish';
  const look = (id: typeof main) => ({
    variant: main === id ? ('primary' as const) : ('ghost' as const),
    className: `min-h-11 w-full ${main === id ? 'text-white' : ''}`,
  });

  return (
    <div className="space-y-4">
      {nothingRecorded ? (
        <p className={quiet}>
          Record what you checked, found or did first. The wording comes from that.
        </p>
      ) : !flow.outcome ? (
        <p className="text-sm text-amber-200">
          Say how it ended in step 2 first: fixed, could not duplicate or deferred. The wording
          depends on it.
        </p>
      ) : null}
      {stale ? (
        <p className="text-sm text-amber-200 [.theme-light_&]:text-amber-800">
          Your notes changed after this was worded.
        </p>
      ) : null}
      <Button {...look('word')} disabled={busy || nothingRecorded} onClick={() => void word()}>
        {wording.busy ? 'Working…' : ready ? 'Word it again' : 'Word it from my notes'}
      </Button>
      {wording.busy ? (
        <div className="flex items-center justify-between gap-3">
          <p className={quiet}>You can write it yourself in the meantime.</p>
          <Button
            variant="ghost"
            className="min-h-11 shrink-0"
            onClick={() => stop.current?.abort()}
          >
            Stop
          </Button>
        </div>
      ) : null}
      {note ? (
        <p role="status" className={quiet}>
          {note}
        </p>
      ) : null}
      <Problem>{wording.error}</Problem>

      <Labeled label="Discrepancy">
        <textarea
          rows={3}
          maxLength={2000}
          disabled={finishing.busy}
          value={writeUp?.discrepancy ?? squawk.description}
          onChange={(e) => edit({ discrepancy: e.target.value })}
          className={area}
        />
      </Labeled>
      <Labeled label="Corrective action">
        <textarea
          rows={7}
          maxLength={4000}
          disabled={finishing.busy}
          value={writeUp?.correctiveAction ?? ''}
          onChange={(e) => edit({ correctiveAction: e.target.value })}
          className={area}
        />
      </Labeled>

      {unbacked.length > 0 ? (
        <div
          role="status"
          className="flex gap-2 rounded-xl border border-amber-400 bg-amber-500/10 p-3 text-sm text-white"
        >
          <FiAlertTriangle className="mt-0.5 shrink-0" aria-hidden />
          <p>
            Not in your notes: <strong>{unbacked.join(', ')}</strong>. Take it out, or add it to
            your notes if it is right.
          </p>
        </div>
      ) : null}
      {writeUp?.missing.length && !stale ? (
        <div className="text-sm text-white/80">
          <p className="font-semibold text-white">Worth adding if you know it</p>
          <ul className="list-disc pl-5">
            {writeUp.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {ready && writeUp ? (
        <div className="space-y-3 border-t border-white/10 pt-4">
          {fillIn && filling === null ? (
            <>
              <p className={quiet}>
                To enter it, open this squawk’s entry form in your maintenance software.
              </p>
              <Button
                {...look('fill')}
                disabled={busy}
                onClick={() => {
                  setFilled(false);
                  setFilling(fillPlan(writeUp));
                }}
              >
                Fill in my open page
              </Button>
            </>
          ) : null}
          {fillIn && filling !== null ? fillIn(filling, () => setFilled(true)) : null}
          <Button
            variant="ghost"
            className="min-h-11 w-full"
            icon={copied === 'Copied' ? <FiCheck aria-hidden /> : <FiCopy aria-hidden />}
            onClick={() =>
              void navigator.clipboard.writeText(writeUpText(writeUp)).then(
                () => setCopied('Copied'),
                () => setCopied('The browser blocked copying')
              )
            }
          >
            <span aria-live="polite">{copied || 'Copy write-up'}</span>
          </Button>

          {logbookOn ? (
            <label className="flex min-h-11 items-center gap-3 text-white">
              <input
                type="checkbox"
                className="h-5 w-5 shrink-0"
                checked={logbookDraft}
                onChange={(e) => setLogbookDraft(e.target.checked)}
              />
              Also save as a logbook draft
            </label>
          ) : null}
          <p className={quiet}>
            {squawk.source === 'manual'
              ? 'Finishing updates AeroGap only.'
              : 'Finishing takes it off your list here, and does not close it in the system it came from.'}{' '}
            You save and sign the record in your maintenance software.
          </p>
          <Button {...look('finish')} disabled={busy} onClick={() => void finishIt()}>
            Finish this squawk
          </Button>
        </div>
      ) : null}
      <Problem>{finishing.error}</Problem>
    </div>
  );
}
