import { FiCheck, FiClock } from 'react-icons/fi';
import { Button } from '../ui';
import { area, quiet } from './flowHelpers';
import { Labeled } from './flowUi';
import type { SquawkFlowState } from './useSquawkFlow';

/** Says why work has stopped, so nobody takes a squawk that is stuck for one that was forgotten. */
export default function WaitingOn({ state: { flow, change } }: { state: SquawkFlowState }) {
  const { waiting } = flow;
  if (!waiting) {
    return (
      <Button
        variant="ghost"
        className="min-h-11"
        icon={<FiClock aria-hidden />}
        onClick={() => change({ waiting: { on: '', expected: '' } })}
      >
        Waiting on a part or an answer
      </Button>
    );
  }
  return (
    <section
      aria-label="Waiting"
      className="space-y-3 rounded-xl border border-dashed border-white/30 p-3"
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <Labeled label="Waiting on">
          <input
            value={waiting.on}
            maxLength={200}
            placeholder="O-ring kit, engineering reply"
            onChange={(e) => change({ waiting: { ...waiting, on: e.target.value } })}
            className={area}
          />
        </Labeled>
        <Labeled label="Expected">
          <input
            type="date"
            value={waiting.expected}
            onChange={(e) => change({ waiting: { ...waiting, expected: e.target.value } })}
            className={area}
          />
        </Labeled>
      </div>
      <p className={quiet}>Home shows this to everyone, and asks about it on the expected day.</p>
      <Button
        variant="secondary"
        className="min-h-11"
        icon={<FiCheck aria-hidden />}
        onClick={() => change({ waiting: null })}
      >
        No longer waiting
      </Button>
    </section>
  );
}
