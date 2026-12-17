import { useState, type FormEvent } from 'react';
import { FiPlus, FiX } from 'react-icons/fi';
import { suggestChecks, type Check, type PastFix } from '../../services/squawkFlow';
import { MONTH_DAY_YEAR, showDate } from '../../utils/dates';
import { Button } from '../ui';
import { area, newId, quiet, useRun } from './flowHelpers';
import { Problem } from './flowUi';
import type { LoadedSquawk, SquawkFlowState } from './useSquawkFlow';

/** The mechanic has done something with it, so new suggestions must not remove it. */
const touched = (c: Check) => c.own || c.done || c.result.trim() !== '';

function Earlier({ title, fixes }: { title: string; fixes: PastFix[] }) {
  if (fixes.length === 0) return null;
  return (
    <details className="rounded-xl border border-white/10 p-3">
      <summary className="cursor-pointer font-semibold text-white">
        {title} ({fixes.length})
      </summary>
      <ul className="mt-2 space-y-3">
        {fixes.map((p) => (
          <li key={p.id} className="text-sm text-white/80">
            {p.date || p.otherAircraft ? (
              <span className="block font-semibold text-white">
                {[p.otherAircraft, p.date && showDate(p.date, MONTH_DAY_YEAR)]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            ) : null}
            {p.problem ? <span className="block">{p.problem}</span> : null}
            <span className="block whitespace-pre-line">{p.fix}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** What to look at, and what was found at each. */
export default function CheckStep({
  squawk,
  state,
  onBusyChange,
}: {
  squawk: LoadedSquawk;
  state: SquawkFlowState;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { past, flow, change, findPassages } = state;
  const checks = flow.checks ?? [];
  const [note, setNote] = useState('');
  const [own, setOwn] = useState('');
  const { busy, error, run } = useRun(onBusyChange);

  const suggest = () =>
    run(async () => {
      setNote('');
      const found = await findPassages();
      const { checks: suggested, left } = await suggestChecks({
        squawk,
        passages: found.passages,
        past: past ?? [],
        done: checks.filter(touched),
      });
      change((latest) => ({
        checks: [
          ...(latest.checks ?? []).filter(touched),
          ...suggested.map((c) => ({ ...c, id: newId(), done: false, result: '' })),
        ],
      }));
      setNote(
        [
          found.note,
          left > 0 &&
            `${left} more ${left === 1 ? 'was' : 'were'} left out for giving a figure your manuals did not back up.`,
        ]
          .filter(Boolean)
          .join(' ')
      );
    });

  const update = (id: string, patch: Partial<Check>) =>
    change({ checks: checks.map((c) => (c.id === id ? { ...c, ...patch } : c)) });

  const addOwn = (event: FormEvent) => {
    event.preventDefault();
    if (!own.trim()) return;
    change({
      checks: [
        ...checks,
        { id: newId(), text: own.trim(), refs: [], done: false, result: '', own: true },
      ],
    });
    setOwn('');
  };

  return (
    <div className="space-y-4">
      <Earlier
        title={`May be related on ${squawk.aircraft.tailNumber}`}
        fixes={(past ?? []).filter((p) => !p.otherAircraft)}
      />
      <Earlier
        title="Fixed on other aircraft of this model"
        fixes={(past ?? []).filter((p) => p.otherAircraft)}
      />

      {checks.length === 0 ? (
        <p className={quiet}>
          Get suggestions from your manuals and this aircraft’s records, or add your own.
        </p>
      ) : (
        <ol className="space-y-3">
          {checks.map((c, i) => (
            <li key={c.id} className="space-y-2 rounded-xl border border-white/10 bg-white/5 p-3">
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  id={`check-${c.id}`}
                  checked={c.done}
                  onChange={(e) => update(c.id, { done: e.target.checked })}
                  className="mt-0.5 h-5 w-5 shrink-0"
                />
                <label htmlFor={`check-${c.id}`} className="min-w-0 flex-1 leading-6 text-white">
                  {c.text}
                </label>
                <button
                  type="button"
                  aria-label={`Remove check ${i + 1}`}
                  onClick={() => change({ checks: checks.filter((x) => x.id !== c.id) })}
                  className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-white/70 hover:bg-white/10 hover:text-white"
                >
                  <FiX aria-hidden />
                </button>
              </div>
              {c.own ? null : c.refs.length > 0 ? (
                <details className="text-sm text-white/80">
                  <summary className="cursor-pointer">
                    From {[...new Set(c.refs.map((r) => r.docName))].join(', ')}
                  </summary>
                  {c.refs.map((r, n) => (
                    <p key={n} className="mt-2 whitespace-pre-line border-l-2 border-white/20 pl-3">
                      {r.excerpt}
                    </p>
                  ))}
                </details>
              ) : (
                <p className={quiet}>General practice, not from your manuals</p>
              )}
              <input
                aria-label={`Result of check ${i + 1}`}
                placeholder="What you found"
                value={c.result}
                maxLength={1000}
                // Writing down a result means the check was made.
                onChange={(e) =>
                  update(c.id, {
                    result: e.target.value,
                    done: c.done || e.target.value.trim() !== '',
                  })
                }
                className={area}
              />
            </li>
          ))}
        </ol>
      )}

      {note ? <p className={quiet}>{note}</p> : null}
      <Problem>{error}</Problem>

      <Button
        variant={checks.length === 0 ? 'primary' : 'ghost'}
        className={`min-h-11 w-full ${checks.length === 0 ? 'text-white' : ''}`}
        disabled={busy}
        onClick={() => void suggest()}
      >
        {busy
          ? 'Looking through manuals and records…'
          : checks.length === 0
            ? 'Suggest what to check'
            : 'Suggest more from what I found'}
      </Button>

      <form onSubmit={addOwn} className="flex gap-2">
        <input
          aria-label="Add your own check"
          placeholder="Add your own check"
          value={own}
          maxLength={600}
          onChange={(e) => setOwn(e.target.value)}
          className={`${area} min-w-0 flex-1`}
        />
        <Button
          type="submit"
          variant="ghost"
          className="min-h-11 shrink-0"
          icon={<FiPlus aria-hidden />}
          disabled={!own.trim()}
        >
          Add
        </Button>
      </form>
    </div>
  );
}
