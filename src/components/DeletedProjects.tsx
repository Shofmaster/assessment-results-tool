import { useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { toast } from 'sonner';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import { getConvexErrorMessage } from '../utils/convexError';

type Deleted = {
  deletionId: Id<'projectDeletions'>;
  name: string;
  deletedAt: number;
  erasedAfter: number;
  deletedBy: string;
};

const day = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

/** Projects that can still be restored. Shows nothing when there are none. */
export function DeletedProjects({ companyId, isDarkMode }: { companyId?: string; isDarkMode: boolean }) {
  const rows = useQuery(
    api.projectDeletion.listRestorable,
    companyId ? { companyId: companyId as Id<'companies'> } : {},
  ) as Deleted[] | undefined;
  const restore = useMutation(api.projectDeletion.restore);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!rows?.length) return null;

  const handleRestore = async (row: Deleted) => {
    setBusyId(row.deletionId);
    try {
      await restore({ deletionId: row.deletionId });
      toast.success(`"${row.name}" is back. A large project can take a few minutes to fill in.`);
    } catch (err: unknown) {
      toast.error(getConvexErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      aria-labelledby="deleted-projects-title"
      className={`overflow-hidden rounded-xl border ${
        isDarkMode ? 'border-white/10 bg-navy-900/40' : 'border-slate-200/90 bg-white/80 shadow-sm'
      }`}
    >
      <div className={`border-b px-4 py-3 ${isDarkMode ? 'border-white/10 bg-white/5' : 'border-slate-200 bg-slate-50/80'}`}>
        <h2 id="deleted-projects-title" className={`text-lg font-medium ${isDarkMode ? 'text-white/90' : 'text-slate-800'}`}>
          Recently deleted projects
        </h2>
      </div>
      <ul className={isDarkMode ? 'divide-y divide-white/10' : 'divide-y divide-slate-200'}>
        {rows.map((row) => (
          <li key={row.deletionId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <div className={`truncate font-medium ${isDarkMode ? 'text-white/90' : 'text-slate-800'}`}>{row.name}</div>
              <div className={`text-xs ${isDarkMode ? 'text-white/65' : 'text-slate-600'}`}>
                Deleted {day(row.deletedAt)} by {row.deletedBy}. Erased for good after {day(row.erasedAfter)}.
              </div>
            </div>
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => void handleRestore(row)}
              aria-label={`Restore ${row.name}`}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium disabled:opacity-60 ${
                isDarkMode
                  ? 'border-sky-light/40 bg-sky/15 text-sky-lighter hover:bg-sky/25'
                  : 'border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100'
              }`}
            >
              {busyId === row.deletionId ? 'Restoring…' : 'Restore'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
