import { useEffect, useId, useRef, useState } from 'react';
import { FiAlertTriangle } from 'react-icons/fi';
import {
  explainFailure,
  fillCmpPage,
  readCmpPage,
  type CmpPage,
  type FillItem,
} from '../../services/cmp/bridge';
import { draftEntries, type DraftEntry } from '../../services/cmp/draftEntries';
import { placeTexts } from '../../services/squawkFlow';
import type { ScanAircraft } from '../../services/jobScan/types';
import { Button } from '../ui';

type Row = DraftEntry & { include: boolean; result?: string };
type Review = { page: CmpPage; rows: Row[]; note: string };

const field =
  'w-full rounded-xl border border-white/20 bg-navy-900 px-3 py-2 text-base text-white disabled:opacity-60';

/**
 * Draft values for the open maintenance page, review them, then type them in.
 * Saving and signing stay in the maintenance software, with the mechanic.
 */
export default function FillIn({
  aircraft,
  otherTails,
  job,
  answer,
  onBusyChange,
  preset,
  texts,
  newRecord,
  onFilled,
}: {
  aircraft: ScanAircraft;
  otherTails: string[];
  job: string;
  answer: string;
  onBusyChange: (busy: boolean) => void;
  /** Text to enter, drafted at once. */
  preset?: string;
  /** Exact text for each marker in `preset`, so AI only chooses the field. */
  texts?: Record<string, string>;
  /** The preset is a new record, so it must never go over an existing entry. */
  newRecord?: boolean;
  onFilled?: () => void;
}) {
  const requestId = useId();
  const [request, setRequest] = useState(preset ?? '');
  const [review, setReview] = useState<Review | null>(null);
  const [filled, setFilled] = useState<{ snapshotId: string; undo: FillItem[] } | null>(null);
  const [otherShown, setOtherShown] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reviewRef = useRef<HTMLDivElement | null>(null);
  const reviewing = review?.page.snapshotId;
  useEffect(() => {
    if (reviewing) reviewRef.current?.scrollIntoView({ block: 'start' });
  }, [reviewing]);
  const filledRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (filled) filledRef.current?.scrollIntoView({ block: 'end' });
  }, [filled]);

  const tail = aircraft.tailNumber;

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    onBusyChange(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.');
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  };

  const draft = () =>
    run(async () => {
      setReview(null);
      setFilled(null);
      setOtherShown([]);
      // Read again: the mechanic may have opened a form since the last read.
      const reply = await readCmpPage({ forFilling: true });
      if (!reply.ok) throw new Error(explainFailure(reply, tail));
      if (reply.page.fields.length === 0) {
        throw new Error('There is nothing to fill in on that page. Open the entry form first.');
      }
      const drafted = await draftEntries({
        request,
        page: reply.page,
        tailNumber: tail,
        job,
        answer,
      });
      const result = texts ? { ...drafted, entries: placeTexts(drafted.entries, texts) } : drafted;
      if (texts && result.entries.length === 0) {
        throw new Error(
          'No place for the write-up was found on that page. Open the entry form for this squawk, then press Draft again, or copy it across.'
        );
      }
      // After a save the last squawk can still be on screen; the next one must not replace it.
      const isText = (f: { type: string }) => f.type === 'textarea';
      const alreadyWritten =
        result.entries.some((e) => e.replaces && isText(e.field)) ||
        (reply.page.fields.some((f) => isText(f) && f.value.trim()) &&
          !result.entries.some((e) => isText(e.field)));
      if (newRecord && alreadyWritten) {
        throw new Error(
          'That form already has an entry in it. Open a new, blank one, then press Draft again.'
        );
      }
      setReview({
        page: reply.page,
        note: result.note,
        rows: result.entries.map((e) => ({ ...e, include: !e.replaces })),
      });
    });

  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  });
  useEffect(() => {
    if (!preset) return;
    const timer = window.setTimeout(() => void draftRef.current(), 0);
    return () => window.clearTimeout(timer);
  }, [preset]);

  const fill = (confirmedOtherTails: boolean) =>
    run(async () => {
      if (!review) return;
      const chosen = review.rows.filter((r) => r.include);
      const reply = await fillCmpPage({
        snapshotId: review.page.snapshotId,
        tail,
        otherTails,
        confirmedOtherTails,
        items: chosen.map((r) => ({ ref: r.field.ref, value: r.value, expect: r.field.value })),
      });
      if (!reply.ok) {
        if (reply.error === 'other-tails') {
          setOtherShown(reply.tails ?? []);
          return;
        }
        throw new Error(explainFailure(reply, tail));
      }
      setOtherShown([]);
      const byRef = new Map(reply.results.map((r) => [r.ref, r]));
      const done = chosen.filter((r) => byRef.get(r.field.ref)?.ok);
      if (done.length > 0) onFilled?.();
      setFilled({
        snapshotId: review.page.snapshotId,
        undo: done.map((r) => ({ ref: r.field.ref, value: r.field.value, expect: r.value })),
      });
      setReview({
        ...review,
        rows: review.rows.map((r) => {
          const result = r.include ? byRef.get(r.field.ref) : undefined;
          return {
            ...r,
            result: !r.include
              ? undefined
              : result?.ok
                ? 'Filled in'
                : `Not filled in. ${result?.reason ?? 'The page did not respond.'}`,
          };
        }),
      });
    });

  const undo = () =>
    run(async () => {
      if (!filled) return;
      const reply = await fillCmpPage({
        snapshotId: filled.snapshotId,
        tail,
        otherTails,
        confirmedOtherTails: true,
        items: filled.undo,
      });
      if (!reply.ok) throw new Error(explainFailure(reply, tail));
      const stuck = reply.results.filter((r) => !r.ok).length;
      setFilled(null);
      setReview(null);
      if (stuck) {
        setError(`${stuck} of ${filled.undo.length} could not be undone. Check them on the page.`);
      }
    });

  const change = (ref: string, patch: Partial<Row>) =>
    setReview((r) =>
      r ? { ...r, rows: r.rows.map((x) => (x.field.ref === ref ? { ...x, ...patch } : x)) } : r
    );

  const count = review?.rows.filter((r) => r.include && r.value !== r.field.value).length ?? 0;

  return (
    <section
      aria-label="Fill in the page"
      className="rounded-2xl border border-white/10 bg-white/5 p-4"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void draft();
        }}
      >
        <label
          htmlFor={requestId}
          className={preset ? 'sr-only' : 'block font-semibold text-white'}
        >
          Fill in the page
        </label>
        <textarea
          id={requestId}
          hidden={preset !== undefined}
          rows={2}
          value={request}
          disabled={busy}
          onChange={(e) => setRequest(e.target.value)}
          placeholder="Write up the squawk. Include what you found or did."
          className={`${field} mt-2`}
        />
        <Button
          type="submit"
          variant={preset && review ? 'ghost' : 'primary'}
          className={'mt-2 min-h-11 w-full' + (preset && review ? '' : ' text-white')}
          disabled={busy || !request.trim()}
        >
          {busy && !review ? 'Drafting…' : preset ? 'Draft again' : 'Draft entries'}
        </Button>
      </form>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-rose-300 [.theme-light_&]:text-rose-700">
          {error}
        </p>
      ) : null}

      {review ? (
        <div ref={reviewRef} className="mt-4 scroll-mt-3 space-y-3">
          <p className="text-sm text-white/80">
            For <strong>{tail}</strong> on {review.page.title || review.page.host}
          </p>
          {review.note ? <p className="text-sm text-white/80">{review.note}</p> : null}
          {review.rows.length === 0 ? (
            <p className="text-sm text-white/80">Nothing to fill in from what is known so far.</p>
          ) : null}
          {review.rows.map((r) => {
            const id = `${requestId}-${r.field.ref}`;
            const locked = busy || filled !== null;
            return (
              <div key={r.field.ref} className="rounded-xl border border-white/10 p-3">
                <label className="flex min-h-8 items-center gap-2 text-sm font-semibold text-white">
                  <input
                    type="checkbox"
                    className="h-5 w-5 shrink-0"
                    checked={r.include}
                    disabled={locked}
                    onChange={(e) => change(r.field.ref, { include: e.target.checked })}
                  />
                  {r.field.label}
                </label>
                {r.replaces ? (
                  <p className="mt-1 text-sm text-amber-200 [.theme-light_&]:text-amber-800">
                    Replaces:{' '}
                    {r.field.options?.find((o) => o.value === r.field.value)?.label ??
                      r.field.value}
                  </p>
                ) : null}
                {r.field.options ? (
                  <select
                    id={id}
                    aria-label={`New value for ${r.field.label}`}
                    value={r.value}
                    disabled={locked}
                    onChange={(e) => change(r.field.ref, { value: e.target.value })}
                    className={`${field} mt-2`}
                  >
                    {r.field.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <textarea
                    id={id}
                    aria-label={`New value for ${r.field.label}`}
                    rows={r.field.type === 'textarea' ? 4 : 1}
                    maxLength={r.field.maxLength}
                    value={r.value}
                    disabled={locked}
                    onChange={(e) =>
                      change(r.field.ref, {
                        value:
                          r.field.type === 'textarea'
                            ? e.target.value
                            : e.target.value.replace(/\n/g, ' '),
                      })
                    }
                    className={`${field} mt-2`}
                  />
                )}
                {r.field.maxLength && r.value.length > r.field.maxLength ? (
                  <p className="mt-1 text-sm text-amber-200 [.theme-light_&]:text-amber-800">
                    Too long for this field: {r.value.length} of {r.field.maxLength} characters.
                  </p>
                ) : null}
                {r.result ? <p className="mt-1 text-sm text-white/80">{r.result}</p> : null}
              </div>
            );
          })}

          {otherShown.length > 0 ? (
            <div
              role="alert"
              className="rounded-xl border border-amber-400 bg-amber-500/10 p-3 text-sm text-white"
            >
              <p className="flex gap-2 font-semibold">
                <FiAlertTriangle className="mt-0.5 shrink-0" aria-hidden />
                That page also shows {otherShown.slice(0, 3).join(', ')}
                {otherShown.length > 3 ? ` and ${otherShown.length - 3} more` : ''}. Is the open
                form for {tail}?
              </p>
              <Button
                variant="ghost"
                className="mt-2 min-h-11"
                disabled={busy}
                onClick={() => void fill(true)}
              >
                Yes, fill in {tail}
              </Button>
            </div>
          ) : null}

          {filled ? (
            <div ref={filledRef} className="scroll-mb-4 space-y-2">
              <p role="status" className="font-semibold text-white">
                Not saved yet. Check the page, then save it there yourself.
              </p>
              {filled.undo.length > 0 ? (
                <Button
                  variant="ghost"
                  className="min-h-11"
                  disabled={busy}
                  onClick={() => void undo()}
                >
                  Undo
                </Button>
              ) : null}
            </div>
          ) : review.rows.length > 0 && otherShown.length === 0 ? (
            <Button
              className="min-h-12 w-full text-white"
              disabled={
                busy ||
                count === 0 ||
                review.rows.some(
                  (r) => r.include && r.field.maxLength && r.value.length > r.field.maxLength
                )
              }
              onClick={() => void fill(false)}
            >
              {busy ? 'Filling in…' : `Fill in ${count} ${count === 1 ? 'field' : 'fields'}`}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
