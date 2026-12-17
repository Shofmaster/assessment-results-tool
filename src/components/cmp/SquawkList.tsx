import { useId, useState } from 'react';
import { FiCheck } from 'react-icons/fi';
import { splitSquawks, type Squawk } from '../../services/cmp/squawkList';
import type { ScanAircraft } from '../../services/jobScan/types';
import { useConfirmDialog } from '../confirm/ConfirmDialogProvider';
import { Button } from '../ui';
import FillIn from './FillIn';

type Item = Squawk & { id: number; reply: string; filled: boolean };

const field =
  'w-full rounded-xl border border-white/20 bg-navy-900 px-3 py-2 text-base text-white disabled:opacity-60';
const plain = (tail: string) => tail.toUpperCase().replace(/[^A-Z0-9]/g, '');

function newEntry(item: Item): string {
  return [
    `Enter this as a new discrepancy, in these words: ${item.text}`,
    item.reply.trim() && `The mechanic was asked "${item.question}" and said: ${item.reply.trim()}`,
    item.ata && `Likely ATA chapter ${item.ata}. Use it only in a chapter field.`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Paste a list of discrepancies, check what AeroGap made of each, then enter
 * them one at a time. The mechanic opens each new form and saves it.
 */
export default function SquawkList({
  aircraft,
  otherTails,
  onBusyChange,
}: {
  aircraft: ScanAircraft | null;
  otherTails: string[];
  onBusyChange: (busy: boolean) => void;
}) {
  const listId = useId();
  const [list, setList] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [openId, setOpenId] = useState<number | null>(null);
  const [splitting, setSplitting] = useState(false);
  const [filling, setFilling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmDialog = useConfirmDialog();
  const tail = aircraft?.tailNumber ?? '';

  const split = async () => {
    if (!aircraft) return;
    setSplitting(true);
    onBusyChange(true);
    setError(null);
    try {
      const found = await splitSquawks(
        list,
        [aircraft.make, aircraft.model].filter(Boolean).join(' ')
      );
      if (found.length === 0) setError('No discrepancies found in that. Paste the list itself.');
      setItems(
        // With no tail of its own, an entry belongs to the aircraft it was pasted for.
        found.map((s, id) => ({ ...s, tail: s.tail || tail, id, reply: '', filled: false }))
      );
      setOpenId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.');
    } finally {
      setSplitting(false);
      onBusyChange(false);
    }
  };

  const change = (id: number, patch: Partial<Item>) =>
    setItems((all) => all.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  if (items.length === 0) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void split();
        }}
      >
        <label htmlFor={listId} className="block font-semibold text-white">
          Paste your discrepancies
        </label>
        <p className="mt-1 text-sm text-white/80">
          One per line works best. You check each one before anything goes into {tail}.
        </p>
        <textarea
          id={listId}
          rows={8}
          value={list}
          disabled={splitting}
          onChange={(e) => setList(e.target.value)}
          className={`${field} mt-2`}
        />
        <Button
          type="submit"
          className="mt-2 min-h-11 w-full text-white"
          disabled={splitting || !list.trim()}
        >
          {splitting ? 'Going through the list…' : 'Go through the list'}
        </Button>
        {error ? (
          <p role="alert" className="mt-3 text-sm text-rose-300 [.theme-light_&]:text-rose-700">
            {error}
          </p>
        ) : null}
      </form>
    );
  }

  const done = items.filter((i) => i.filled).length;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold text-white" role="status">
          {done} of {items.length} filled in
        </p>
        <Button
          variant="ghost"
          className="min-h-11 shrink-0"
          disabled={filling}
          onClick={async () => {
            if (
              done === items.length ||
              (await confirmDialog({
                title: 'Clear this list?',
                message: 'Your changes to it will be lost.',
                confirmLabel: 'Clear list',
              }))
            ) {
              setItems([]);
              setList('');
            }
          }}
        >
          New list
        </Button>
      </div>
      <p className="text-sm text-white/80">
        For each one, open a new, blank discrepancy in your maintenance software, then press Fill
        in.
      </p>
      <ol className="space-y-3">
        {items.map((item, index) => {
          const open = openId === item.id;
          const otherTail = plain(item.tail) !== plain(tail);
          return (
            <li
              key={item.id}
              aria-label={`Squawk ${index + 1}`}
              className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-3"
            >
              <p className="flex items-center justify-between gap-2 text-sm font-semibold text-white">
                <span>
                  {index + 1}
                  {item.ata ? `, ATA ${item.ata}` : ''}
                </span>
                {item.filled ? (
                  <span className="flex items-center gap-1">
                    <FiCheck aria-hidden /> Filled in
                  </span>
                ) : null}
              </p>
              <textarea
                aria-label={`Write-up for squawk ${index + 1}`}
                rows={3}
                value={item.text}
                disabled={open}
                onChange={(e) => change(item.id, { text: e.target.value })}
                className={field}
              />
              {item.question ? (
                <label className="block text-sm text-white">
                  {item.question}
                  <input
                    value={item.reply}
                    disabled={open}
                    onChange={(e) => change(item.id, { reply: e.target.value })}
                    placeholder="Leave blank if you do not know"
                    className={`${field} mt-1`}
                  />
                </label>
              ) : null}
              <div className="text-sm leading-6 text-white/90">
                <p className="font-semibold text-white">Suggested resolution</p>
                <p>{item.suggestion || 'None. This one needs the manual.'}</p>
              </div>
              {otherTail || !aircraft ? (
                <p className="text-sm text-amber-200 [.theme-light_&]:text-amber-800">
                  This one is for {item.tail}. Choose that aircraft above to enter it.
                </p>
              ) : open ? (
                <>
                  <FillIn
                    aircraft={aircraft}
                    otherTails={otherTails}
                    job=""
                    answer=""
                    preset={newEntry(item)}
                    newRecord
                    onFilled={() => change(item.id, { filled: true })}
                    onBusyChange={(busy) => {
                      setFilling(busy);
                      onBusyChange(busy);
                    }}
                  />
                  <Button
                    variant="ghost"
                    className="min-h-11 w-full"
                    disabled={filling}
                    onClick={() => setOpenId(null)}
                  >
                    {item.filled ? 'I saved it. Back to the list' : 'Back to the list'}
                  </Button>
                </>
              ) : (
                <Button
                  variant={item.filled ? 'ghost' : 'primary'}
                  className={`min-h-11 w-full ${item.filled ? '' : 'text-white'}`}
                  disabled={filling || !item.text.trim()}
                  onClick={() => setOpenId(item.id)}
                >
                  {item.filled ? 'Fill in again' : 'Fill in'}
                </Button>
              )}
            </li>
          );
        })}
      </ol>
      <p className="text-sm text-white/80">
        Suggestions are general experience, not from the manual, and are not entered for you. Check
        the manual before doing the work.
      </p>
    </div>
  );
}
