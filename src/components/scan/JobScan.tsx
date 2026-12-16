import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { FiCamera, FiImage, FiRotateCcw } from 'react-icons/fi';
import { useAppStore } from '../../store/appStore';
import { photoToJpegBase64, useLiveCamera } from '../../hooks/useLiveCamera';
import { ClaudeRateLimitError, ClaudeRequestCancelledError } from '../../services/claudeProxy';
import { readScreen } from '../../services/jobScan/screenReader';
import { Button } from '../ui';
import JobAircraft from './JobAircraft';
import { useJob } from './useJob';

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
  const job = useJob(projectId);
  const { fleet, facts, pending, applyReading } = job;
  const [reading, setReading] = useState(false);
  const [asking, setAsking] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  /** Live reading stops on an error (no AI key, limit reached) until the next tap. */
  const [halted, setHalted] = useState(false);

  const readAbort = useRef<AbortController | null>(null);
  useEffect(() => () => readAbort.current?.abort(), []);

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
    job.reset();
    setHalted(false);
    attend();
  };

  const chips = [
    ...facts.faultCodes,
    ...facts.ataChapters.map((a) => `ATA ${a.replace(/^ATA\s*/i, '')}`),
    ...facts.partNumbers.map((p) => `P/N ${p}`),
  ];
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
    <div className="relative mx-auto w-full max-w-6xl p-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:p-6">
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
        <JobAircraft
          job={job}
          busy={asking}
          pickHint="Point at the tail number, or pick one"
          onBusyChange={onBusyChange}
        />
      </div>
    </div>
  );
}
