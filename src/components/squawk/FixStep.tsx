import { useId } from 'react';
import { FiPlus, FiX } from 'react-icons/fi';
import type { Flow, Part } from '../../services/squawkFlow';
import { Button } from '../ui';
import { area, newId, quiet } from './flowHelpers';
import { Labeled } from './flowUi';
import type { SquawkFlowState } from './useSquawkFlow';

const OUTCOMES: Array<[NonNullable<Flow['outcome']>, string]> = [
  ['fixed', 'Fixed'],
  ['no_fault', 'Could not duplicate'],
  ['deferred', 'Deferred'],
];
const PART_FIELDS: Array<[keyof Omit<Part, 'id'>, string]> = [
  ['description', 'Part'],
  ['partNumber', 'Part number'],
  ['serialOff', 'Serial off'],
  ['serialOn', 'Serial on'],
];
const NO_DEFERRAL: NonNullable<Flow['deferral']> = { item: '', category: '', expires: '' };

/** What was found and done, in the mechanic's own words. Nothing here is filled in for them. */
export default function FixStep({ state: { flow, change } }: { state: SquawkFlowState }) {
  const outcomeName = useId();
  const parts = flow.parts ?? [];
  const deferral = flow.deferral ?? NO_DEFERRAL;
  return (
    <div className="space-y-4">
      <p className={quiet}>Notes are fine. The write-up is worded from what you put here.</p>
      <Labeled label="What you found">
        <textarea
          rows={3}
          maxLength={4000}
          value={flow.found ?? ''}
          onChange={(e) => change({ found: e.target.value })}
          className={area}
        />
      </Labeled>
      <Labeled label="What you did">
        <textarea
          rows={4}
          maxLength={4000}
          value={flow.done ?? ''}
          onChange={(e) => change({ done: e.target.value })}
          className={area}
        />
      </Labeled>

      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-semibold text-white">Parts</legend>
        {parts.map((p, i) => (
          <div key={p.id} className="rounded-xl border border-white/10 p-3">
            <div className="grid grid-cols-2 gap-2">
              {PART_FIELDS.map(([key, label]) => (
                <label key={key} className="block text-sm text-white">
                  {label}
                  <input
                    aria-label={`${label}, part ${i + 1}`}
                    value={p[key]}
                    maxLength={200}
                    onChange={(e) =>
                      change({
                        parts: parts.map((x) =>
                          x.id === p.id ? { ...x, [key]: e.target.value } : x
                        ),
                      })
                    }
                    className={`${area} mt-1`}
                  />
                </label>
              ))}
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 min-h-11"
              icon={<FiX aria-hidden />}
              onClick={() => change({ parts: parts.filter((x) => x.id !== p.id) })}
            >
              Remove part {i + 1}
            </Button>
          </div>
        ))}
        <Button
          variant="ghost"
          className="min-h-11"
          icon={<FiPlus aria-hidden />}
          onClick={() =>
            change({
              parts: [
                ...parts,
                { id: newId(), description: '', partNumber: '', serialOff: '', serialOn: '' },
              ],
            })
          }
        >
          Add a part
        </Button>
      </fieldset>

      <Labeled label="Manual, task and revision used">
        <input
          value={flow.dataUsed ?? ''}
          maxLength={500}
          onChange={(e) => change({ dataUsed: e.target.value })}
          className={area}
        />
      </Labeled>

      <fieldset>
        <legend className="mb-1 text-sm font-semibold text-white">How it ended</legend>
        <div className="flex flex-wrap gap-2">
          {OUTCOMES.map(([id, label]) => (
            <label
              key={id}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-white/20 px-3 text-white"
            >
              <input
                type="radio"
                name={outcomeName}
                checked={flow.outcome === id}
                onChange={() => change({ outcome: id })}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      {flow.outcome === 'deferred' ? (
        <div className="space-y-3">
          <Labeled label="MEL item or other authority">
            <input
              value={deferral.item}
              maxLength={200}
              onChange={(e) => change({ deferral: { ...deferral, item: e.target.value } })}
              className={area}
            />
          </Labeled>
          <div className="grid grid-cols-2 gap-3">
            <Labeled label="Category">
              <input
                value={deferral.category}
                maxLength={50}
                onChange={(e) => change({ deferral: { ...deferral, category: e.target.value } })}
                className={area}
              />
            </Labeled>
            <Labeled label="Expires">
              <input
                type="date"
                value={deferral.expires}
                disabled={deferral.noExpiry}
                onChange={(e) => change({ deferral: { ...deferral, expires: e.target.value } })}
                className={area}
              />
            </Labeled>
          </div>
          <label className="flex min-h-11 items-center gap-3 text-white">
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0"
              checked={deferral.noExpiry ?? false}
              onChange={(e) =>
                change({ deferral: { ...deferral, expires: '', noExpiry: e.target.checked } })
              }
            />
            No expiry date
          </label>
        </div>
      ) : null}
    </div>
  );
}
