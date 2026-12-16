import { useCallback, useEffect, useRef, useState } from 'react';
import { FiRefreshCw } from 'react-icons/fi';
import { ClaudeRequestCancelledError } from '../../services/claudeProxy';
import { recordActivity } from '../../hooks/useIdleLogout';
import { explainFailure, pageText, readCmpPage, workingInCmp } from '../../services/cmp/bridge';
import { coerceReading, readPageText } from '../../services/jobScan/screenReader';
import { useAppStore } from '../../store/appStore';
import JobAircraft from '../scan/JobAircraft';
import { useJob } from '../scan/useJob';
import { Button } from '../ui';
import FillIn from './FillIn';

const HIGHLIGHT = 'Highlight the squawk on the page, then click Read page.';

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
  const [pageName, setPageName] = useState('');
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState('');
  const abortRef = useRef<AbortController | null>(null);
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
      const text = pageText(reply.page);
      const result = text ? await readPageText(text, abort.signal) : coerceReading({});
      if (abort.signal.aborted) return;
      // Each page is its own record; nothing carries over from the last one.
      clearFacts();
      setAnswer('');
      const { aircraft: open } = reply.page;
      // The page's own "Reg #" outranks a tail the AI picked out of the text.
      applyReading(
        open
          ? { ...result, useful: true, tailNumber: open.tail, aircraftSerial: open.serial }
          : result
      );
      if (!result.useful) setError(HIGHLIGHT);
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

  return (
    <div className="relative space-y-4 p-3">
      <header className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-sm text-white/80" title={pageName}>
          {pageName || 'Your maintenance software'}
        </p>
        <Button
          variant="ghost"
          className="min-h-11 shrink-0 whitespace-nowrap"
          icon={<FiRefreshCw aria-hidden />}
          disabled={reading || busy || !fleetReady}
          onClick={() => void read()}
        >
          {reading ? 'Reading…' : 'Read page'}
        </Button>
      </header>

      {error ? (
        <p role="alert" className="text-sm text-amber-200 [.theme-light_&]:text-amber-800">
          {error}
        </p>
      ) : null}

      {!facts.plainEnglish && !error ? <p className="text-sm text-white/80">{HIGHLIGHT}</p> : null}

      {facts.plainEnglish ? (
        <section
          aria-label="What the page says"
          className="rounded-2xl border border-white/10 bg-white/5 p-4"
        >
          <p className="leading-7 text-white">{facts.plainEnglish}</p>
          {facts.problem ? (
            <p className="mt-2 text-sm text-white/80">As written: {facts.problem}</p>
          ) : null}
        </section>
      ) : null}

      <JobAircraft
        job={job}
        busy={busy}
        pickHint="Open a record, or pick one"
        onBusyChange={setBusy}
        onAnswer={onAnswer}
      />

      {aircraft && !job.pending ? (
        <FillIn
          key={aircraft._id}
          aircraft={aircraft}
          otherTails={(fleet ?? []).filter((a) => a._id !== aircraft._id).map((a) => a.tailNumber)}
          job={job.observation}
          answer={answer}
          onBusyChange={setBusy}
        />
      ) : null}
    </div>
  );
}
