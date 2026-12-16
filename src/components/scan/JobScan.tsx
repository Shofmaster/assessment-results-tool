import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router';
import { FiAlertTriangle, FiCamera, FiCheck, FiImage, FiRotateCcw } from 'react-icons/fi';
import { useAppStore } from '../../store/appStore';
import { useTheme } from '../../context/ThemeContext';
import { FEATURE_KEYS } from '../../config/featureKeys';
import { useIsFeatureEnabled } from '../../hooks/useConvexData';
import {
  useAircraftAssetsForLibrary,
  useTechnicalPublicationsByAircraft,
} from '../../hooks/useLibraryConvexData';
import { photoToJpegBase64, useLiveCamera } from '../../hooks/useLiveCamera';
import { ClaudeRateLimitError, ClaudeRequestCancelledError } from '../../services/claudeProxy';
import { identifyAircraft, type IdentityResult } from '../../services/jobScan/aircraftIdentity';
import { manualLabel, scopeManuals } from '../../services/jobScan/manualScope';
import {
  addReading,
  describeFacts,
  EMPTY_FACTS,
  readScreen,
} from '../../services/jobScan/screenReader';
import type { ScanAircraft, ScanPublication, ScreenReading } from '../../services/jobScan/types';
import AskPanel from '../ask/AskPanel';
import { Button } from '../ui';
import UnknownAircraft from './UnknownAircraft';

const DIAGNOSE = 'What is causing this, and what should I check first?';

type PendingIdentity = {
  identity:
    | Exclude<IdentityResult, { status: 'none' } | { status: 'certain' }>
    | {
        status: 'switch';
        candidates: ScanAircraft[];
      };
  reading: ScreenReading;
};

function aircraftName(a: ScanAircraft): string {
  return [a.make, a.model].filter(Boolean).join(' ') || 'Make and model not on file';
}

/**
 * Ask an Expert with a camera: point at a squawk, data plate or fault screen,
 * confirm the aircraft once, and get answers from that aircraft's manuals only.
 */
export default function JobScan() {
  const projectId = useAppStore((s) => s.activeProjectId);
  if (!projectId) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center">
        <div>
          <FiCamera className="mx-auto mb-3 text-4xl text-white/30" aria-hidden />
          <h2 className="mb-1 text-lg font-semibold text-white/80">No Project Selected</h2>
          <p className="text-sm text-white/60">
            Select a project so AeroGap knows which aircraft and manuals to use.
          </p>
        </div>
      </div>
    );
  }
  return <JobScanForProject key={projectId} projectId={projectId} />;
}

function JobScanForProject({ projectId }: { projectId: string }) {
  const isDarkMode = useTheme().theme === 'dark';
  const enableRecordTools = useIsFeatureEnabled(FEATURE_KEYS.ASK_RECORD_TOOLS);
  const fleet = useAircraftAssetsForLibrary(projectId) as ScanAircraft[] | undefined;

  const [aircraftId, setAircraftId] = useState<string | null>(null);
  const [facts, setFacts] = useState(EMPTY_FACTS);
  const [pending, setPending] = useState<PendingIdentity | null>(null);
  const [includeUnassigned, setIncludeUnassigned] = useState(false);
  const [reading, setReading] = useState(false);
  const [asking, setAsking] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  /** Live reading stops on an error (no AI key, limit reached) until the next tap. */
  const [halted, setHalted] = useState(false);

  const readAbort = useRef<AbortController | null>(null);
  useEffect(() => () => readAbort.current?.abort(), []);

  const aircraft = fleet?.find((a) => a._id === aircraftId) ?? null;
  const publications = useTechnicalPublicationsByAircraft(projectId, aircraft?._id) as
    | ScanPublication[]
    | undefined;

  const scope = useMemo(
    () =>
      aircraft && publications ? scopeManuals(publications, aircraft, facts.partNumbers) : null,
    [aircraft, publications, facts.partNumbers]
  );
  const askScope = useMemo(() => {
    if (!aircraft || !scope) return null;
    const used = includeUnassigned ? [...scope.manuals, ...scope.unassigned] : scope.manuals;
    const unassigned = new Set(scope.unassigned.map((p) => p.documentId));
    return {
      tailNumber: aircraft.tailNumber,
      strictDocuments: true,
      documentIds: [...new Set(used.map((p) => p.documentId))],
      documentLabels: Object.fromEntries(
        used.map((p) => [
          p.documentId,
          unassigned.has(p.documentId)
            ? `${manualLabel(p)}, not linked to an aircraft`
            : manualLabel(p),
        ])
      ),
    };
  }, [aircraft, scope, includeUnassigned]);

  const selectAircraft = (next: ScanAircraft | null, from?: ScreenReading) => {
    setPending(null);
    if (next?._id !== aircraftId) {
      setIncludeUnassigned(false);
      // Facts gathered on one aircraft must not follow the mechanic to another.
      if (aircraftId) setFacts(from ? addReading(EMPTY_FACTS, from) : EMPTY_FACTS);
      else if (from) setFacts((f) => addReading(f, from));
    }
    setAircraftId(next?._id ?? null);
  };

  const applyReading = (r: ScreenReading) => {
    if (!r.useful) return;
    const identity = identifyAircraft(r, fleet ?? []);
    if (identity.status === 'none') {
      setFacts((f) => addReading(f, r));
      return;
    }
    if (identity.status === 'certain') {
      if (!aircraftId) selectAircraft(identity.aircraft, r);
      else if (identity.aircraft._id === aircraftId) setFacts((f) => addReading(f, r));
      else
        setPending({ identity: { status: 'switch', candidates: [identity.aircraft] }, reading: r });
      return;
    }
    if (identity.status === 'confirm' && aircraftId) {
      if (identity.candidates.some((a) => a._id === aircraftId)) {
        setFacts((f) => addReading(f, r));
      } else {
        setPending({ identity: { status: 'switch', candidates: identity.candidates }, reading: r });
      }
      return;
    }
    // Held back from the job until the mechanic says which aircraft it belongs to.
    setPending({ identity, reading: r });
  };

  const read = async (jpeg: string, live: boolean) => {
    readAbort.current?.abort();
    const abort = new AbortController();
    readAbort.current = abort;
    setReading(true);
    setReadError(null);
    try {
      const result = await readScreen(jpeg, { live, signal: abort.signal });
      if (readAbort.current !== abort) return;
      setHalted(false);
      if (!result.useful && !live) {
        setReadError('Nothing readable in that view. Move closer, or cut the glare.');
      }
      applyReading(result);
    } catch (err) {
      if (readAbort.current !== abort || err instanceof ClaudeRequestCancelledError) return;
      setHalted(true);
      setReadError(
        err instanceof ClaudeRateLimitError
          ? 'Reading too fast for the AI limit. Wait a few seconds, then tap Read now.'
          : err instanceof Error
            ? err.message
            : 'That view could not be read.'
      );
    } finally {
      if (readAbort.current === abort) setReading(false);
    }
  };

  const { videoRef, status, idle, capture, attend } = useLiveCamera({
    paused: reading || asking || halted || pending !== null || fleet === undefined,
    onFrame: (jpeg) => void read(jpeg, true),
  });

  const readNow = () => {
    attend();
    const jpeg = capture();
    if (jpeg) void read(jpeg, false);
  };

  const onPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await read(await photoToJpegBase64(file), false);
    } catch {
      setReadError('That photo could not be opened. Try a JPEG or PNG.');
    }
  };

  const onBusyChange = useCallback((busy: boolean) => {
    // A question outranks a background read; they share one request queue.
    if (busy) readAbort.current?.abort();
    if (busy) setReading(false);
    setAsking(busy);
  }, []);

  const startOver = () => {
    readAbort.current?.abort();
    setReading(false);
    setReadError(null);
    setPending(null);
    setFacts(EMPTY_FACTS);
    setAircraftId(null);
    setIncludeUnassigned(false);
    setHalted(false);
    attend();
  };

  const observation = describeFacts(facts);
  const chips = [
    ...facts.faultCodes,
    ...facts.ataChapters.map((a) => `ATA ${a.replace(/^ATA\s*/i, '')}`),
    ...facts.partNumbers.map((p) => `P/N ${p}`),
  ];
  const quickQuestions = observation
    ? [
        ...(facts.problem || facts.faultCodes.length ? [{ text: DIAGNOSE, fullAnswer: true }] : []),
        ...facts.suggestedQuestions.map((text) => ({ text })),
      ]
    : [];

  const cameraOn = status === 'starting' || status === 'live';
  const liveLabel = reading
    ? 'Reading…'
    : asking
      ? 'Paused while answering'
      : halted
        ? 'Live reading paused'
        : idle
          ? 'Paused to save AI usage. Tap Read now to carry on.'
          : fleet === undefined
            ? 'Loading aircraft…'
            : status === 'live'
              ? 'Hold steady on a squawk, tail number or data plate'
              : 'Starting camera…';
  const panel = 'rounded-2xl border border-white/10 bg-white/5 p-4';

  return (
    <div className="mx-auto w-full max-w-6xl p-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:p-6">
      <div className="space-y-4">
        {cameraOn ? (
          <div className="relative overflow-hidden rounded-2xl bg-black">
            <video
              ref={videoRef}
              playsInline
              muted
              aria-label="Live camera view"
              className="h-[38vh] w-full object-contain lg:h-[50vh]"
            />
            <p
              role="status"
              className="absolute inset-x-0 bottom-0 bg-black/75 px-4 py-2 text-sm font-medium text-[#fff]"
            >
              {liveLabel}
            </p>
          </div>
        ) : (
          <div className={panel}>
            <p className="font-semibold text-white">
              {status === 'blocked'
                ? 'Camera access is blocked'
                : 'Live camera is not available here'}
            </p>
            <p className="mt-1 text-sm text-white/70">
              {status === 'blocked'
                ? 'Allow the camera for this site in your browser settings, then reload. You can also take a photo.'
                : 'Take a photo instead. Live view needs a camera and a secure (https) connection.'}
            </p>
            {reading ? (
              <p role="status" className="mt-2 text-sm text-white">
                Reading…
              </p>
            ) : null}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {cameraOn ? (
            <Button
              className="min-h-12 flex-1 whitespace-nowrap !px-3 text-white"
              icon={<FiCamera aria-hidden />}
              onClick={readNow}
              disabled={status !== 'live' || reading || asking || fleet === undefined}
            >
              Read now
            </Button>
          ) : null}
          <label
            className={`flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/5 px-3 font-semibold text-white focus-within:ring-2 focus-within:ring-sky ${fleet === undefined || asking ? 'pointer-events-none opacity-50' : ''}`}
          >
            <FiImage aria-hidden /> Photo
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              disabled={fleet === undefined || asking}
              onChange={(e) => void onPhoto(e)}
            />
          </label>
          <Button
            variant="ghost"
            className="min-h-12 whitespace-nowrap !px-3"
            icon={<FiRotateCcw aria-hidden />}
            onClick={startOver}
          >
            New job
          </Button>
        </div>

        {readError ? (
          <p role="alert" className="text-sm text-rose-300 [.theme-light_&]:text-rose-700">
            {readError}
          </p>
        ) : null}

        {facts.plainEnglish || chips.length > 0 ? (
          <section className={panel} aria-label="What the camera sees">
            <p className="text-base leading-7 text-white">{facts.plainEnglish}</p>
            {facts.problem ? (
              <p className="mt-2 text-sm text-white/70">As written: {facts.problem}</p>
            ) : null}
            {chips.length > 0 ? (
              <ul className="mt-3 flex flex-wrap gap-2">
                {chips.map((c) => (
                  <li
                    key={c}
                    className="rounded-lg bg-white/10 px-2.5 py-1 font-mono text-sm text-white"
                  >
                    {c}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}
      </div>

      <div className="mt-4 space-y-4 lg:mt-0">
        {/* Sticky: a wrong-aircraft warning must show while an answer is being read. */}
        {pending ? (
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
                onAdded={(id) => {
                  const from = pending.reading;
                  setFacts((f) => addReading(aircraftId ? EMPTY_FACTS : f, from));
                  setIncludeUnassigned(false);
                  setPending(null);
                  setAircraftId(id);
                }}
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
                      onClick={() => {
                        if (a._id === aircraftId) setFacts((f) => addReading(f, pending.reading));
                        selectAircraft(a, pending.reading);
                      }}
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
            <Button variant="ghost" className="mt-3 min-h-11" onClick={() => setPending(null)}>
              {aircraft ? `Stay on ${aircraft.tailNumber}` : 'Not this one'}
            </Button>
          </section>
        ) : null}

        <section className={panel}>
          <label htmlFor="scan-aircraft" className="block text-sm font-medium text-white/70">
            Aircraft
          </label>
          <select
            id="scan-aircraft"
            value={aircraftId ?? ''}
            disabled={!fleet?.length || asking}
            onChange={(e) => selectAircraft(fleet?.find((a) => a._id === e.target.value) ?? null)}
            className="mt-1 min-h-12 w-full rounded-xl border border-white/20 bg-navy-900 px-3 text-base font-semibold text-white disabled:opacity-60"
          >
            <option value="">
              {fleet === undefined
                ? 'Loading aircraft…'
                : fleet.length
                  ? 'Point at the tail number, or pick one'
                  : 'No aircraft in this project yet'}
            </option>
            {fleet?.map((a) => (
              <option key={a._id} value={a._id}>
                {a.tailNumber} – {aircraftName(a)}
              </option>
            ))}
          </select>

          {aircraft ? (
            scope ? (
              <div className="mt-3 text-sm text-white/80">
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
                    Also search {scope.unassigned.length} not linked to any aircraft. Check they
                    apply.
                  </label>
                ) : null}
              </div>
            ) : (
              <p className="mt-3 text-sm text-white/70">Finding manuals…</p>
            )
          ) : null}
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
      </div>
    </div>
  );
}
