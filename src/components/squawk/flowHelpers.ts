import { useState } from 'react';

export const area =
  'w-full rounded-xl border border-white/20 bg-navy-900 px-3 py-2 text-base font-normal text-white placeholder:text-white/60 [.theme-light_&]:placeholder:text-slate-500 disabled:opacity-60';
export const quiet = 'text-sm text-white/70';

export const newId = () => Math.random().toString(36).slice(2, 10);

/** Runs one slow thing at a time and keeps its error for the screen. */
export function useRun(onBusyChange?: (busy: boolean) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    onBusyChange?.(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.');
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  };
  return { busy, error, run };
}
