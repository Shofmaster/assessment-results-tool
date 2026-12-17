import { useState, type FormEvent } from 'react';
import type { Id } from '../../../convex/_generated/dataModel';
import { useCreateManualDiscrepancy } from '../../hooks/useConvexData';
import { Button } from '../ui';
import { area, useRun } from './flowHelpers';
import { Labeled, Problem } from './flowUi';

/** Writes down a new squawk and starts working it. */
export default function StartSquawk({
  projectId,
  aircraftId,
  initial = '',
  onStarted,
}: {
  projectId: string;
  aircraftId: string | null;
  /** The squawk on the open maintenance page, when there is one. */
  initial?: string;
  onStarted: (id: string) => void;
}) {
  const create = useCreateManualDiscrepancy();
  const [text, setText] = useState(initial);
  const { busy, error, run } = useRun();

  const start = (event: FormEvent) => {
    event.preventDefault();
    if (!aircraftId || !text.trim()) return;
    void run(async () => {
      const id = await create({
        projectId: projectId as Id<'projects'>,
        aircraftId: aircraftId as Id<'aircraftAssets'>,
        description: text.trim(),
      });
      onStarted(String(id));
    });
  };

  return (
    <form onSubmit={start} className="space-y-3">
      <Labeled label="Squawk, as written">
        <textarea
          rows={4}
          maxLength={2000}
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          className={area}
        />
      </Labeled>
      <Button
        type="submit"
        className="min-h-11 w-full text-white"
        disabled={busy || !aircraftId || !text.trim()}
      >
        {busy ? 'Starting…' : 'Start this squawk'}
      </Button>
      <Problem>{error}</Problem>
    </form>
  );
}
