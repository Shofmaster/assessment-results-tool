import { useCallback, useEffect, useRef, useState } from 'react';
import { FiRefreshCw } from 'react-icons/fi';
import { ClaudeRequestCancelledError } from '../../services/claudeProxy';
import { recordActivity } from '../../hooks/useIdleLogout';
import {
  explainFailure,
  explainNoLook,
  isOldExtension,
  lookInCmp,
  OLD_EXTENSION,
  pageSearchText,
  pageText,
  readCmpPage,
  workingInCmp,
  type LookKind,
} from '../../services/cmp/bridge';
import { coerceReading, readPageText } from '../../services/jobScan/screenReader';
import { FEATURE_KEYS } from '../../config/featureKeys';
import { useTheme } from '../../context/ThemeContext';
import { useIsFeatureEnabled } from '../../hooks/useConvexData';
import { useAppStore } from '../../store/appStore';
import AskPanel, { type AskLookup, type AskOpenPage } from '../ask/AskPanel';
import { AircraftSelect, ManualsInUse, PendingAircraft } from '../scan/JobAircraft';
import { useJob } from '../scan/useJob';
import { Button } from '../ui';
import { ExtensionUpdate } from './ExtensionNotice';
import FillIn from './FillIn';
import SavePageRecords from './SavePageRecords';
import SquawkGuide from './SquawkGuide';
import SquawkList from './SquawkList';

/** For a page read before its aircraft is known: no manuals, so none can be the wrong ones. */
const NO_MANUALS = { strictDocuments: true, documentIds: [] };

const plain = (tail: string) => tail.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * AeroGap beside the shop's maintenance software. The browser extension opens
 * it as a movable window about a quarter of the screen wide.
 */
export default function SideWindow() {
  const projectId = useAppStore((s) => s.activeProjectId);
  // Someone busy in the maintenance software has not walked away from AeroGap.
  useEffect(() => {
    const timer = window.setInterval(() => {
      void workingInCmp().then((working) => {
        if (working) recordActivity();
      });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  if (!projectId) {
    return (
      <p className="p-4 text-white/80">
        Choose a project in AeroGap first, so it knows which aircraft and manuals to use.
      </p>
    );
  }
  return <SideWindowForProject key={projectId} projectId={projectId} />;
}

function SideWindowForProject({ projectId }: { projectId: string }) {
  const job = useJob(projectId);
  const { fleet, aircraft, facts, applyReading, clearFacts } = job;
  const isDarkMode = useTheme().theme === 'dark';
  const enableRecordTools = useIsFeatureEnabled(FEATURE_KEYS.ASK_RECORD_TOOLS);
  const [tab, setTab] = useState<'ask' | 'guide' | 'fill' | 'list'>('ask');
  const [pageName, setPageName] = useState('');
  const [reading, setReading] = useState(false);
  const [reads, setReads] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  /** The record `job.observation` was read from. */
  const readFrom = useRef('');
  useEffect(() => () => abortRef.current?.abort(), []);

  const read = async () => {
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    setReading(true);
    setError(null);
    try {
      const reply = await readCmpPage();
      if (abort.signal.aborted) return;
      if (!reply.ok) throw new Error(explainFailure(reply));
      setPageName(reply.page.title || reply.page.host);
      setReads((n) => n + 1);
      const text = pageText(reply.page);
      const result = text ? await readPageText(text, abort.signal) : coerceReading({});
      if (abort.signal.aborted) return;
      // Each page is its own record; nothing carries over from the last one.
      clearFacts();
      readFrom.current = pageSearchText(reply.page);
      setAnswer('');
      const { aircraft: open } = reply.page;
      // The page's own "Reg #" outranks a tail the AI picked out of the text.
      applyReading(
        open
          ? { ...result, useful: true, tailNumber: open.tail, aircraftSerial: open.serial }
          : result
      );
      if (isOldExtension(reply.page)) setError(OLD_EXTENSION);
    } catch (err) {
      if (abort.signal.aborted || err instanceof ClaudeRequestCancelledError) return;
      setError(err instanceof Error ? err.message : 'That page could not be read.');
    } finally {
      if (abortRef.current === abort) setReading(false);
    }
  };

  // Clicking the toolbar button is the request to read, so the first read needs no second click.
  const readRef = useRef(read);
  useEffect(() => {
    readRef.current = read;
  });
  const fleetReady = fleet !== undefined;
  useEffect(() => {
    if (!fleetReady) return;
    const timer = window.setTimeout(() => void readRef.current(), 0);
    return () => window.clearTimeout(timer);
  }, [fleetReady]);

  const onAnswer = useCallback((text: string) => setAnswer(text), []);

  // Every question looks at the page again: the mechanic may have moved on or highlighted more.
  const readOpenPage = async (question: string, earlier: string): Promise<AskOpenPage | null> => {
    if (job.pending) throw new Error('Confirm the aircraft above first, then ask again.');
    const reply = await readCmpPage({ question, earlier });
    if (!reply.ok) {
      setError(explainFailure(reply));
      return null;
    }
    if (isOldExtension(reply.page)) throw new Error(OLD_EXTENSION);
    const open = reply.page.aircraft?.tail;
    if (open && aircraft && plain(open) !== plain(aircraft.tailNumber)) {
      throw new Error(`The page is now on ${open}. Click Read page, then ask again.`);
    }
    setError(null);
    const title = reply.page.title || reply.page.host;
    setPageName(title);
    // The short reading searches better, but only while it still describes this record.
    const now = pageSearchText(reply.page);
    const searchText = (now === readFrom.current && job.observation) || now;
    return { title, text: pageText(reply.page), searchText };
  };

  // Searches or opens a task for the question being asked, then puts the mechanic's own tab back.
  const lookUp = async (kind: LookKind, term: string): Promise<AskLookup> => {
    const reply = await lookInCmp(kind, term);
    if (!reply.ok) return { none: explainNoLook(reply) };
    const { aircraft: open, rows, times, title } = reply.page;
    if (open && aircraft && plain(open.tail) !== plain(aircraft.tailNumber))
      return {
        none: `That page is for ${open.tail}, not ${aircraft.tailNumber}, so it was not used.`,
      };
    const what = kind === 'open' ? `Task ${term}` : `Search for "${term}"`;
    if (rows.length === 0)
      return { none: `${what}: no matching rows showed. That does not prove it is not tracked.` };
    return {
      title: `${what}, ${title}`,
      text: [...times, `${what}, matching rows:`, ...rows].join('\n'),
    };
  };

  const otherTails = (fleet ?? []).filter((a) => a._id !== aircraft?._id).map((a) => a.tailNumber);
  const about = aircraft?.tailNumber;
  const hasManuals = Boolean(job.askScope?.documentIds.length);
  const questions = [
    ...(hasManuals ? job.quickQuestions : []),
    ...(facts.problem
      ? [
          ...(hasManuals ? [] : [{ text: 'What should I check first?' }]),
          { text: 'Where do I look in the manual?' },
          ...(about && enableRecordTools
            ? [{ text: `Has this happened before on ${about}?` }]
            : []),
        ]
      : []),
    ...(facts.plainEnglish ? [{ text: 'Sum up this page' }] : []),
    ...(hasManuals ? [] : facts.suggestedQuestions.map((text) => ({ text }))),
  ].slice(0, 6);

  return (
    <div className="flex h-full flex-col">
      <header className="shrink-0 space-y-2 border-b border-white/10 p-3">
        <ExtensionUpdate />
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <AircraftSelect job={job} busy={busy} pickHint="Open a record, or pick one" />
          </div>
          <Button
            variant="ghost"
            className="min-h-12 shrink-0 whitespace-nowrap"
            icon={<FiRefreshCw aria-hidden />}
            disabled={reading || busy || !fleetReady}
            onClick={() => void read()}
          >
            {reading ? 'Reading…' : 'Read page'}
          </Button>
        </div>
        <div role="group" aria-label="What to do" className="flex gap-1 rounded-xl bg-white/5 p-1">
          {(
            [
              ['ask', 'Ask'],
              ['guide', 'Squawk'],
              ['fill', 'Fill in'],
              ['list', 'List'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
              className={`min-h-11 flex-1 rounded-lg px-2 text-sm font-semibold text-white ${tab === id ? 'bg-white/20' : 'hover:bg-white/10'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {error || job.pending ? (
        <div className="shrink-0 space-y-3 p-3 pb-0">
          {error ? (
            <p role="alert" className="text-sm text-amber-200 [.theme-light_&]:text-amber-800">
              {error}
            </p>
          ) : null}
          <PendingAircraft job={job} />
        </div>
      ) : null}

      {aircraft && !job.pending && reads > 0 ? (
        <SavePageRecords
          key={`${aircraft._id}-${reads}`}
          projectId={projectId}
          aircraft={aircraft}
          otherTails={otherTails}
        />
      ) : null}

      {/* All stay mounted, so switching never loses a conversation or a draft. */}
      <div className={`min-h-0 flex-1 ${tab === 'ask' ? '' : 'hidden'}`}>
        {aircraft && !job.askScope ? (
          <p className="p-3 text-sm text-white/70">Getting {about} ready…</p>
        ) : (
          <AskPanel
            // One aircraft per conversation, so answers about another never carry over.
            key={aircraft?._id ?? 'none'}
            projectId={projectId}
            scope={job.askScope ?? NO_MANUALS}
            isDarkMode={isDarkMode}
            observation={job.observation}
            quickQuestions={questions}
            onBusyChange={setBusy}
            onAnswer={onAnswer}
            enableRecordTools={enableRecordTools}
            readOpenPage={readOpenPage}
            lookUp={lookUp}
            docked
            placeholder="Ask about this page…"
            contextLabel="Check the manual before doing the work."
            intro={
              <section aria-label="What the page says" className="space-y-2 text-white">
                {pageName ? (
                  <p className="truncate text-sm text-white/70" title={pageName}>
                    {pageName}
                  </p>
                ) : null}
                {facts.plainEnglish ? (
                  <p className="leading-7">{facts.plainEnglish}</p>
                ) : !error ? (
                  <p className="text-sm text-white/80">
                    {reading
                      ? 'Looking at your page…'
                      : 'Ask about anything in the lists on this page, or open a work order or squawk and ask about that. If AeroGap misses something, highlight it and ask again.'}
                  </p>
                ) : null}
                {facts.problem ? (
                  <p className="text-sm text-white/80">As written: {facts.problem}</p>
                ) : null}
                {hasManuals ? <ManualsInUse job={job} /> : null}
              </section>
            }
          />
        )}
      </div>

      <div className={`min-h-0 flex-1 overflow-y-auto p-3 ${tab === 'ask' ? 'hidden' : ''}`}>
        {aircraft && !job.pending ? null : (
          <p className="text-sm text-white/80">Choose the aircraft first.</p>
        )}
        <div className={job.pending ? 'hidden' : undefined}>
          {aircraft ? (
            <div className={tab === 'guide' ? undefined : 'hidden'}>
              <SquawkGuide
                key={aircraft._id}
                projectId={projectId}
                aircraft={aircraft}
                otherTails={otherTails}
                problem={facts.problem}
                onBusyChange={setBusy}
              />
            </div>
          ) : null}
          {aircraft ? (
            <div className={tab === 'fill' ? undefined : 'hidden'}>
              <FillIn
                key={aircraft._id}
                aircraft={aircraft}
                otherTails={otherTails}
                job={job.observation}
                answer={answer}
                onBusyChange={setBusy}
              />
            </div>
          ) : null}
          {/* Not tied to one aircraft: a pasted list can cover several. */}
          <div className={tab === 'list' && aircraft ? undefined : 'hidden'}>
            <SquawkList aircraft={aircraft} otherTails={otherTails} onBusyChange={setBusy} />
          </div>
        </div>
      </div>
    </div>
  );
}
