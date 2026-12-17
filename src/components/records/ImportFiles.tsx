import { useMemo, useRef, useState } from 'react';
import { useMutation } from 'convex/react';
import { FiUpload, FiX } from 'react-icons/fi';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useQuery } from '../../hooks/useConvexQueryNoThrow';
import type { MappableField, MappedEntry } from '../../services/csvImporter';
import {
  DUE_LIST_PROVIDERS,
  detectDateOrder,
  dueListProviderLabel,
  rememberColumns,
  type DueListField,
  type DueListProvider,
} from '../../services/dueListImporter';
import {
  compareDue,
  fileProblem,
  newEntries,
  planDue,
  planLogbook,
  readRecordFile,
  type FleetTail,
  type RecordFile,
  type StoredDue,
} from '../../services/recordFiles';
import { formatDateOnly } from '../../utils/dueForecast';
import { area, newId, quiet, useRun } from '../squawk/flowHelpers';
import { Labeled, Problem } from '../squawk/flowUi';
import { Button, GlassCard } from '../ui';

const DUE_COLUMNS: Array<[DueListField, string]> = [
  ['title', 'Item'],
  ['ataChapter', 'ATA or task number'],
  ['nextDueDate', 'Due date'],
  ['nextDueHours', 'Due hours'],
  ['nextDueCycles', 'Due cycles or landings'],
  ['lastDoneDate', 'Last done date'],
  ['intervalText', 'Interval'],
  ['remainingText', 'Remaining'],
];
const LOGBOOK_COLUMNS: Array<[MappableField, string]> = [
  ['entryDate', 'Date'],
  ['workPerformed', 'Work performed'],
  ['ataChapter', 'ATA'],
  ['totalTimeAtEntry', 'Total time'],
  ['totalCyclesAtEntry', 'Cycles'],
  ['totalLandingsAtEntry', 'Landings'],
  ['signerName', 'Signed by'],
  ['signerCertNumber', 'Certificate number'],
  ['adReferences', 'ADs'],
  ['sbReferences', 'Service bulletins'],
];
const select = `${area} min-h-11`;
const amber = 'text-sm text-amber-200 [.theme-light_&]:text-amber-800';
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One place for any export: it works out what each file is and shows what will change. */
export default function ImportFiles({
  projectId,
  fleet,
}: {
  projectId: string;
  fleet: FleetTail[];
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [files, setFiles] = useState<
    Array<{ id: string; name: string; file?: RecordFile; error?: string }>
  >([]);

  const take = async (list: File[]) => {
    for (const file of list) {
      const id = newId();
      const read = await readRecordFile(file).then(
        (r) => ({ file: r }),
        (err) => ({ error: err instanceof Error ? err.message : 'This file could not be read.' })
      );
      setFiles((f) => [...f, { id, name: file.name, ...read }]);
    }
  };
  const putAway = (id: string) => setFiles((f) => f.filter((x) => x.id !== id));

  return (
    <section aria-label="Bring in files" className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void take([...e.dataTransfer.files]);
        }}
        className={`flex flex-col items-start gap-3 rounded-2xl border border-dashed p-4 sm:flex-row sm:items-center sm:justify-between ${
          over ? 'border-sky-light bg-white/10' : 'border-white/30'
        }`}
      >
        <div>
          <h2 className="font-semibold text-white">Bring in an export</h2>
          <p className={quiet}>
            Drop due lists or logbook exports here, from CAMP, Veryon, Traxxall, Bluetail or a
            spreadsheet. CSV or Excel.
          </p>
        </div>
        <Button
          className="min-h-11 shrink-0"
          icon={<FiUpload aria-hidden />}
          onClick={() => picker.current?.click()}
        >
          Choose files
        </Button>
        <input
          ref={picker}
          type="file"
          multiple
          accept=".csv,.tsv,.txt,.xlsx,.xls"
          aria-label="Files to bring in"
          className="hidden"
          onChange={(e) => {
            void take([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </div>
      {files.map(({ id, name, file, error }) =>
        file ? (
          <OneFile
            key={id}
            projectId={projectId}
            fleet={fleet}
            initial={file}
            onClose={() => putAway(id)}
          />
        ) : (
          <GlassCard key={id} padding="sm" className="flex items-start justify-between gap-3">
            <div>
              <p className="font-semibold text-white">{name}</p>
              <Problem>{error}</Problem>
            </div>
            <CloseButton name={name} onClick={() => putAway(id)} />
          </GlassCard>
        )
      )}
    </section>
  );
}

function CloseButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Put away ${name}`}
      onClick={onClick}
      className="grid size-11 shrink-0 place-items-center rounded-lg text-white hover:bg-white/10"
    >
      <FiX aria-hidden />
    </button>
  );
}

function ColumnSelect({
  label,
  value,
  headers,
  onChange,
}: {
  label: string;
  value: string | null;
  headers: string[];
  onChange: (value: string | null) => void;
}) {
  return (
    <Labeled label={label}>
      <select
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
        className={select}
      >
        <option value="">Not in the file</option>
        {headers.map((h, i) => (
          <option key={i} value={h}>
            {h}
          </option>
        ))}
      </select>
    </Labeled>
  );
}

function OneFile({
  projectId,
  fleet,
  initial,
  onClose,
}: {
  projectId: string;
  fleet: FleetTail[];
  initial: RecordFile;
  onClose: () => void;
}) {
  const pid = projectId as Id<'projects'>;
  const saveDue = useMutation(api.externalDueItems.save);
  const addEntries = useMutation(api.logbookEntries.addBatch);
  const [file, setFile] = useState(initial);
  const [picked, setPicked] = useState(fleet.length === 1 ? fleet[0]._id : '');
  const [whole, setWhole] = useState(true);
  const [done, setDone] = useState<string | null>(null);
  const { busy, error, run } = useRun();
  const change = (patch: Partial<RecordFile>) => setFile((f) => ({ ...f, ...patch }));

  const isDue = file.kind === 'due';
  const storedDue = useQuery(
    api.externalDueItems.listByProject,
    isDue ? { projectId: pid } : 'skip'
  ) as StoredDue[] | undefined;
  const storedLog = useQuery(
    api.logbookEntries.listByProject,
    isDue ? 'skip' : { projectId: pid }
  ) as MappedEntry[] | undefined;

  const problem = fileProblem(file, picked);
  const duePlan = useMemo(
    () => (isDue && !problem ? planDue(file, fleet, picked) : null),
    [isDue, problem, file, fleet, picked]
  );
  const logPlan = useMemo(
    () => (!isDue && !problem ? planLogbook(file, fleet, picked) : null),
    [isDue, problem, file, fleet, picked]
  );
  const changes = useMemo(
    () =>
      duePlan && storedDue && compareDue(storedDue, duePlan.ready, file.provider, file.asOf),
    [duePlan, storedDue, file.provider, file.asOf]
  );
  const fresh = useMemo(
    () => logPlan && storedLog && newEntries(storedLog, logPlan.ready),
    [logPlan, storedLog]
  );
  const plan = duePlan ?? logPlan;
  const datesUnclear = useMemo(
    () => isDue && detectDateOrder(file.rows, file.headers, file.due).unclear,
    [isDue, file.rows, file.headers, file.due]
  );

  const save = () =>
    run(async () => {
      if (duePlan) {
        const r = await saveDue({
          projectId: pid,
          provider: file.provider,
          asOf: file.asOf,
          complete: whole,
          items: duePlan.ready.map((i) => ({
            ...i,
            aircraftId: i.aircraftId as Id<'aircraftAssets'>,
          })),
        });
        rememberColumns(file.headers, {
          provider: file.provider,
          mapping: { ...file.due, tailNumber: file.tailColumn },
          dayFirst: file.dayFirst,
        });
        setDone(`Saved: ${r.added} added, ${r.updated} updated, ${r.removed} removed.`);
      } else if (fresh) {
        let added = 0;
        for (let i = 0; i < fresh.length; i += 100) {
          const ids = await addEntries({
            projectId: pid,
            entries: fresh.slice(i, i + 100) as never,
            skipExisting: true,
          });
          added += ids.length;
        }
        setDone(`Saved: ${count(added, 'logbook entry', 'logbook entries')} added.`);
      }
    });

  if (done) {
    return (
      <GlassCard padding="sm" className="flex items-center justify-between gap-3">
        <p role="status" className="min-w-0 break-words text-white">
          <span className="font-semibold">{file.name}</span> {done}
        </p>
        <CloseButton name={file.name} onClick={onClose} />
      </GlassCard>
    );
  }

  const ready = plan?.ready.length ?? 0;
  const planes = count(
    new Set((plan?.ready ?? []).map((r) => r.aircraftId)).size,
    'aircraft',
    'aircraft'
  );
  const canSave = ready > 0 && (isDue ? Boolean(changes && file.asOf) : Boolean(fresh?.length));
  const mapping = (isDue ? file.due : file.logbook) as Record<string, string | null>;

  return (
    <GlassCard padding="sm" className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold text-white">{file.name}</p>
          <p className={quiet}>{count(file.rows.length, 'row')}</p>
        </div>
        <CloseButton name={file.name} onClick={onClose} />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Labeled label="What it is">
          <select
            value={file.kind}
            onChange={(e) => change({ kind: e.target.value as RecordFile['kind'] })}
            className={select}
          >
            <option value="due">Due list</option>
            <option value="logbook">Logbook entries</option>
          </select>
        </Labeled>
        {isDue ? (
          <>
            <Labeled label="From">
              <select
                value={file.provider}
                onChange={(e) => change({ provider: e.target.value as DueListProvider })}
                className={select}
              >
                {DUE_LIST_PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {dueListProviderLabel(p)}
                  </option>
                ))}
                <option value="generic">Other</option>
              </select>
            </Labeled>
            <Labeled label="Correct as of">
              <input
                type="date"
                value={file.asOf}
                max={formatDateOnly(new Date())}
                onChange={(e) => change({ asOf: e.target.value })}
                className={select}
              />
            </Labeled>
            <Labeled label="Dates are">
              <select
                value={file.dayFirst ? 'day' : 'month'}
                onChange={(e) => change({ dayFirst: e.target.value === 'day' })}
                className={select}
              >
                <option value="month">Month first (12/25/2026)</option>
                <option value="day">Day first (25/12/2026)</option>
              </select>
            </Labeled>
          </>
        ) : null}
        {file.tailColumn ? null : (
          <Labeled label="Aircraft">
            <select value={picked} onChange={(e) => setPicked(e.target.value)} className={select}>
              <option value="">Choose an aircraft</option>
              {fleet.map((a) => (
                <option key={a._id} value={a._id}>
                  {a.tailNumber}
                </option>
              ))}
            </select>
          </Labeled>
        )}
      </div>

      <details open={problem?.includes('column') || undefined}>
        <summary className="cursor-pointer py-2 text-sm text-white">Columns</summary>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <ColumnSelect
            label="Aircraft"
            value={file.tailColumn}
            headers={file.headers}
            onChange={(tailColumn) => change({ tailColumn })}
          />
          {(isDue ? DUE_COLUMNS : LOGBOOK_COLUMNS).map(([field, label]) => (
            <ColumnSelect
              key={field}
              label={label}
              value={mapping[field]}
              headers={file.headers}
              onChange={(value) =>
                change({ [isDue ? 'due' : 'logbook']: { ...mapping, [field]: value } })
              }
            />
          ))}
        </div>
      </details>

      {problem ? <p className={amber}>{problem}</p> : null}
      {datesUnclear ? (
        <p className={amber}>
          Dates in this file could be read either way. Check “Dates are” before saving.
        </p>
      ) : null}
      {plan ? (
        <div className="space-y-1 text-sm text-white">
          <p>
            {ready === 0
              ? 'Nothing in this file is for an aircraft in this project.'
              : changes
                ? `${count(ready, 'item')} for ${planes}: ${changes.added} new, ${changes.changed} changed, ${changes.same} the same.`
                : fresh
                  ? `${count(ready, 'entry', 'entries')} for ${planes}: ${fresh.length} new, ${ready - fresh.length} already here.`
                  : 'Comparing with what is here…'}
          </p>
          {changes?.newer ? (
            <p className={amber}>
              AeroGap already has newer details for {count(changes.newer, 'item')}. Those will be
              left alone.
            </p>
          ) : null}
          {plan.unknownTails.length ? (
            <p className={amber}>
              Left out, not in this project: {plan.unknownTails.slice(0, 8).join(', ')}
              {plan.unknownTails.length > 8 ? ` and ${plan.unknownTails.length - 8} more` : ''}.
            </p>
          ) : null}
          {plan.skipped ? (
            <p className={quiet}>
              {count(plan.skipped, 'row')} left out for having no description or aircraft.
            </p>
          ) : null}
          {plan.warnings.length ? (
            <details>
              <summary className={`cursor-pointer ${amber}`}>
                {count(plan.warnings.length, 'warning')} about this file
              </summary>
              <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5">
                {plan.warnings.slice(0, 50).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </details>
          ) : null}
          {changes?.missing ? (
            <label className="flex items-start gap-3 py-2">
              <input
                type="checkbox"
                checked={whole}
                onChange={(e) => setWhole(e.target.checked)}
                className="mt-0.5 size-5 shrink-0"
              />
              <span>
                Remove {count(changes.missing, 'item')} no longer on this list. Turn this off if the
                file is only part of the list.
              </span>
            </label>
          ) : null}
        </div>
      ) : null}

      <Button
        className="min-h-11 w-full sm:w-auto"
        disabled={busy || !canSave}
        onClick={() => void save()}
      >
        {busy ? 'Saving…' : isDue ? 'Save due list' : 'Save entries'}
      </Button>
      <Problem>{error}</Problem>
    </GlassCard>
  );
}
