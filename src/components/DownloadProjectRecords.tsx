import { useState } from 'react';
import { useConvex } from 'convex/react';
import { FiDownload } from 'react-icons/fi';
import { toast } from 'sonner';
import { downloadBlob } from '../utils/downloadBlob';
import { buildProjectRecordsZip, projectRecordsFilename } from '../utils/projectRecordsExport';

/** Shown where a project is about to be deleted, because nothing is kept after the hold. */
export function DownloadProjectRecords({
  projectId,
  projectName,
  isDarkMode,
}: {
  projectId: string;
  projectName: string;
  isDarkMode: boolean;
}) {
  const convex = useConvex();
  const [busy, setBusy] = useState(false);

  const download = async () => {
    setBusy(true);
    try {
      const result = await buildProjectRecordsZip(convex, projectId);
      downloadBlob(result.blob, projectRecordsFilename(projectName));
      if (result.missingFiles > 0) {
        toast.warning(
          `Downloaded, but ${result.missingFiles} file${result.missingFiles === 1 ? ' is' : 's are'} missing. They are listed in the zip. Try again before you delete.`,
        );
      } else {
        toast.success(`Downloaded ${result.records} records and ${result.files} files`);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not download the records');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`rounded-lg border p-3 text-sm ${
        isDarkMode ? 'border-white/15 bg-white/5 text-white/80' : 'border-slate-200 bg-slate-50 text-slate-700'
      }`}
    >
      <p>
        AeroGap keeps no copy once the 30 days are up. If you must keep these maintenance records, download them now
        as spreadsheets and files.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => void download()}
        className={`mt-2 inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 font-medium disabled:opacity-60 ${
          isDarkMode ? 'border-white/20 hover:bg-white/10' : 'border-slate-300 hover:bg-white'
        }`}
      >
        <FiDownload aria-hidden />
        {busy ? 'Preparing download…' : 'Download all records'}
      </button>
    </div>
  );
}
