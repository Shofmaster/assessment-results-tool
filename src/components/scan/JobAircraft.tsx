import { Link } from 'react-router';
import { FiAlertTriangle, FiCheck } from 'react-icons/fi';
import { FEATURE_KEYS } from '../../config/featureKeys';
import { useTheme } from '../../context/ThemeContext';
import { useIsFeatureEnabled } from '../../hooks/useConvexData';
import { manualLabel } from '../../services/jobScan/manualScope';
import type { ScanAircraft } from '../../services/jobScan/types';
import AskPanel from '../ask/AskPanel';
import { Button } from '../ui';
import UnknownAircraft from './UnknownAircraft';
import type { Job } from './useJob';

const panel = 'rounded-2xl border border-white/10 bg-white/5 p-4';

function aircraftName(a: ScanAircraft): string {
  return [a.make, a.model].filter(Boolean).join(' ') || 'Make and model not on file';
}

/** Asks which aircraft it is when a reading does not settle it. Sticky, so it shows while an answer is being read. */
export function PendingAircraft({ job }: { job: Job }) {
  const isDarkMode = useTheme().theme === 'dark';
  const { projectId, aircraft, pending, confirmPending, dismissPending, confirmAdded } = job;
  if (!pending) return null;
  return (
    <section
      className={`sticky top-2 z-20 max-h-[80vh] overflow-y-auto rounded-2xl border border-amber-400 p-4 shadow-lg ${isDarkMode ? 'bg-[#2a2a24]' : 'bg-amber-50'}`}
      role="alert"
    >
      {pending.identity.status === 'unknown' ? (
        <UnknownAircraft
          key={pending.identity.tailNumber}
          projectId={projectId}
          tailNumber={pending.identity.tailNumber}
          serialSeen={pending.reading.aircraftSerial}
          onAdded={confirmAdded}
        />
      ) : (
        <>
          <p className="flex items-start gap-2 font-semibold text-white">
            <FiAlertTriangle
              className="mt-1 shrink-0 text-amber-300 [.theme-light_&]:text-amber-700"
              aria-hidden
            />
            {pending.identity.status === 'switch'
              ? `This looks like a different aircraft. You are working on ${aircraft?.tailNumber}.`
              : pending.identity.status === 'conflict'
                ? pending.identity.reason
                : pending.identity.matchedBy === 'tail'
                  ? 'Is this the aircraft?'
                  : 'Matched by serial number only. Is this the aircraft?'}
          </p>
          <div className="mt-3 space-y-2">
            {pending.identity.candidates.map((a) => (
              <button
                key={a._id}
                type="button"
                onClick={() => confirmPending(a)}
                className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-left text-white hover:bg-white/15"
              >
                <FiCheck className="shrink-0 text-xl" aria-hidden />
                <span>
                  <span className="block text-lg font-bold">{a.tailNumber}</span>
                  <span className="block text-sm text-white/80">
                    {aircraftName(a)}
                    {a.serial ? `, S/N ${a.serial}` : ''}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <Button variant="ghost" className="mt-3 min-h-11" onClick={dismissPending}>
        {aircraft ? `Stay on ${aircraft.tailNumber}` : 'Not this one'}
      </Button>
    </section>
  );
}

export function AircraftSelect({
  job,
  busy,
  pickHint,
}: {
  job: Job;
  busy: boolean;
  /** Shown in the list until an aircraft is chosen. */
  pickHint: string;
}) {
  const { fleet, aircraft, selectAircraft } = job;
  return (
    <>
      <label htmlFor="scan-aircraft" className="block text-sm font-medium text-white/70">
        Aircraft
      </label>
      <select
        id="scan-aircraft"
        value={aircraft?._id ?? ''}
        disabled={!fleet?.length || busy}
        onChange={(e) => selectAircraft(fleet?.find((a) => a._id === e.target.value) ?? null)}
        className="mt-1 min-h-12 w-full rounded-xl border border-white/20 bg-navy-900 px-3 text-base font-semibold text-white disabled:opacity-60"
      >
        <option value="">
          {fleet === undefined
            ? 'Loading aircraft…'
            : fleet.length
              ? pickHint
              : 'No aircraft in this project yet'}
        </option>
        {fleet?.map((a) => (
          <option key={a._id} value={a._id}>
            {a.tailNumber} – {aircraftName(a)}
          </option>
        ))}
      </select>
    </>
  );
}

/** Which manuals answers come from, and the choice to include unlinked ones. */
export function ManualsInUse({ job }: { job: Job }) {
  const { aircraft, scope, includeUnassigned, setIncludeUnassigned } = job;
  if (!aircraft) return null;
  if (!scope) return <p className="text-sm text-white/70">Finding manuals…</p>;
  return (
    <div className="text-sm text-white/80">
      {scope.manuals.length > 0 ? (
        <details>
          <summary className="cursor-pointer py-1">
            Answering from {scope.manuals.length}{' '}
            {scope.manuals.length === 1 ? 'manual' : 'manuals'} for {aircraft.tailNumber}
          </summary>
          <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto">
            {scope.manuals.map((p) => (
              <li key={`${p.documentId}-${p.title}`}>{manualLabel(p)}</li>
            ))}
          </ul>
        </details>
      ) : (
        <p className="text-amber-200 [.theme-light_&]:text-amber-800">
          No manuals are linked to {aircraft.tailNumber} yet.{' '}
          <Link to="/library" className="underline">
            Link them in the Library
          </Link>
        </p>
      )}
      {scope.unassigned.length > 0 ? (
        <label className="mt-2 flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            className="h-5 w-5 shrink-0"
            checked={includeUnassigned}
            onChange={(e) => setIncludeUnassigned(e.target.checked)}
          />
          Also search {scope.unassigned.length} not linked to any aircraft. Check they apply.
        </label>
      ) : null}
    </div>
  );
}

/** Confirm the aircraft, see which manuals apply, and ask about the job. */
export default function JobAircraft({
  job,
  busy,
  pickHint,
  onBusyChange,
}: {
  job: Job;
  busy: boolean;
  /** Shown in the aircraft list until one is chosen. */
  pickHint: string;
  onBusyChange: (busy: boolean) => void;
}) {
  const isDarkMode = useTheme().theme === 'dark';
  const enableRecordTools = useIsFeatureEnabled(FEATURE_KEYS.ASK_RECORD_TOOLS);
  const { projectId, aircraft, askScope, observation, quickQuestions } = job;

  return (
    <>
      <PendingAircraft job={job} />

      <section className={`${panel} space-y-3`}>
        <div>
          <AircraftSelect job={job} busy={busy} pickHint={pickHint} />
        </div>
        <ManualsInUse job={job} />
      </section>

      {aircraft && askScope ? (
        <section className={panel} aria-label={`Ask about ${aircraft.tailNumber}`}>
          <AskPanel
            key={aircraft._id}
            projectId={projectId}
            scope={askScope}
            isDarkMode={isDarkMode}
            observation={observation}
            quickQuestions={quickQuestions}
            onBusyChange={onBusyChange}
            fullHeight
            enableRecordTools={enableRecordTools}
            placeholder={`Ask about ${aircraft.tailNumber}…`}
            contextLabel="Check every step against the cited manual page and revision before doing the work."
          />
        </section>
      ) : (
        <p className="px-1 text-sm text-white/70">
          Answers start once the aircraft is set, so they come from the right manuals.
        </p>
      )}
    </>
  );
}
