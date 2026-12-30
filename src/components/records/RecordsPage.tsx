import { useState, type FormEvent, type ReactNode } from 'react';
import { useMutation } from 'convex/react';
import { Link } from 'react-router';
import { FiExternalLink } from 'react-icons/fi';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useIsLogbookEnabled } from '../../hooks/useConvexData';
import { useQuery } from '../../hooks/useConvexQueryNoThrow';
import { dueListProviderLabel, type DueListProvider } from '../../services/dueListImporter';
import { useAppStore } from '../../store/appStore';
import { ageText, isOld } from '../../utils/recordAge';
import { area, quiet, useRun } from '../squawk/flowHelpers';
import { Labeled, Problem } from '../squawk/flowUi';
import { Button, GlassCard, PageHeader, ProjectGate } from '../ui';
import ImportFiles from './ImportFiles';

export interface AircraftRecords {
  _id: string;
  tailNumber: string;
  makeModel: string;
  synced: boolean;
  times: {
    hours: number | null;
    cycles: number | null;
    landings: number | null;
    asOf: string | null;
  };
  due: Array<{ provider: string; count: number; newest: string; oldest: string }>;
  logbook: { latestWork: string | null; addedAt: string } | null;
  links: Array<{ name: string; url: string }>;
}

const amber = 'text-amber-200 [.theme-light_&]:text-amber-800';
const textButton = 'min-h-9 underline underline-offset-2 disabled:opacity-60';
const number = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });

/** How current each aircraft's records are, where the originals live, and how to update them. */
export default function RecordsPage() {
  const projectId = useAppStore((s) => s.activeProjectId);
  const allowed = useIsLogbookEnabled();
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        variant="compact"
        title="Records"
        subtitle="Your own systems keep the official records. AeroGap keeps a dated copy to search and answer from."
        className="!mb-0"
      />
      {!projectId ? (
        <ProjectGate hint="Choose one from the menu to see its aircraft records." />
      ) : !allowed ? (
        <p className="text-white">
          Records are part of the Logbook module. A company admin can turn it on.
        </p>
      ) : (
        <ProjectRecords key={projectId} projectId={projectId} />
      )}
    </div>
  );
}

function ProjectRecords({ projectId }: { projectId: string }) {
  const fleet = useQuery(api.records.status, { projectId: projectId as Id<'projects'> }) as
    | AircraftRecords[]
    | undefined;
  if (!fleet) return <p className={quiet}>Loading records…</p>;
  if (fleet.length === 0) {
    return (
      <p className="text-white">
        Add an aircraft in{' '}
        <Link to="/fleet" className="underline">
          Fleet
        </Link>{' '}
        first. Records are kept by aircraft.
      </p>
    );
  }
  return (
    <>
      <ImportFiles projectId={projectId} fleet={fleet} />
      <ul className="grid items-start gap-4 lg:grid-cols-2">
        {fleet.map((aircraft) => (
          <li key={aircraft._id}>
            <AircraftCard aircraft={aircraft} />
          </li>
        ))}
      </ul>
      <p className={quiet}>
        To update from your maintenance software, open its due list and click the AeroGap button in
        your browser. The side window offers to bring these records up to date.
      </p>
    </>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5rem_1fr] gap-3 py-2 text-sm">
      <dt className="text-white/70">{label}</dt>
      <dd className="min-w-0 text-white">{children}</dd>
    </div>
  );
}

function Age({ day, prefix }: { day: string | null; prefix: string }) {
  return (
    <span className={`block ${isOld(day) ? amber : 'text-white/70'}`}>
      {prefix} {ageText(day)}
    </span>
  );
}

function AircraftCard({ aircraft }: { aircraft: AircraftRecords }) {
  const { times, due, logbook } = aircraft;
  const { busy, error, run } = useRun();
  const removeOld = useMutation(api.externalDueItems.removeOld);
  const totals = [
    times.hours !== null && `${number(times.hours)} hours`,
    times.landings !== null && `${number(times.landings)} landings`,
    times.cycles !== null && `${number(times.cycles)} cycles`,
  ].filter(Boolean);

  const sourceName = (provider: string) =>
    provider === 'generic'
      ? 'another system'
      : dueListProviderLabel(provider as DueListProvider);

  /** With a day, only items not seen since then; without one, that system's whole list. */
  const remove = (provider: string, before?: string) => {
    const what = before
      ? `due items that were not there on ${before}`
      : `due list from ${sourceName(provider)}`;
    const sure = window.confirm(
      `Remove ${aircraft.tailNumber}'s ${what} from AeroGap? Your maintenance software is not changed.`
    );
    if (!sure) return;
    void run(async () => {
      await removeOld({
        aircraftId: aircraft._id as Id<'aircraftAssets'>,
        provider,
        before,
      });
    });
  };

  return (
    <GlassCard padding="sm">
      <h2 className="font-semibold text-white">
        {aircraft.tailNumber}{' '}
        <span className="text-sm font-normal text-white/70">{aircraft.makeModel}</span>
      </h2>
      <dl className="mt-1 divide-y divide-white/10">
        <Line label="Times">
          {totals.length ? (
            <>
              {totals.join(', ')}
              <Age
                day={times.asOf}
                prefix={aircraft.synced ? 'Synced from Avianis' : 'Correct as of'}
              />
            </>
          ) : (
            'Not on file'
          )}
        </Line>
        <Line label="Due list">
          {due.length === 0
            ? 'None yet'
            : due.map((list) => (
                <div key={list.provider} className="mb-1 last:mb-0">
                  {list.count} item{list.count === 1 ? '' : 's'} from{' '}
                  {sourceName(list.provider)}
                  <Age day={list.newest} prefix="Last checked" />
                  {list.oldest < list.newest ? (
                    <span className="flex flex-wrap items-center gap-x-2">
                      <span className={amber}>Some last seen {ageText(list.oldest)}</span>
                      <button
                        type="button"
                        disabled={busy}
                        className={textButton}
                        onClick={() => remove(list.provider, list.newest)}
                      >
                        Remove older items
                      </button>
                    </span>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Remove the due list from ${sourceName(list.provider)}`}
                    className={textButton}
                    onClick={() => remove(list.provider)}
                  >
                    Remove list
                  </button>
                </div>
              ))}
          {due.length > 1 ? (
            <span className="block text-white/70">
              An item in more than one list is counted once in what is due.
            </span>
          ) : null}
        </Line>
        <Line label="Logbook">
          {logbook ? (
            <>
              <Link to="/logbook" className="underline underline-offset-2">
                {logbook.latestWork ? `Latest entry ${logbook.latestWork}` : 'Undated entries'}
              </Link>
              <span className="block text-white/70">Last added to {ageText(logbook.addedAt)}</span>
            </>
          ) : (
            'None yet'
          )}
        </Line>
        <Line label="Originals">
          <Originals aircraft={aircraft} />
        </Line>
      </dl>
      <Problem>{error}</Problem>
    </GlassCard>
  );
}

/** Links to where the official records are kept, such as the aircraft's page in Bluetail. */
function Originals({ aircraft }: { aircraft: AircraftRecords }) {
  const setLinks = useMutation(api.records.setLinks);
  const { busy, error, run } = useRun();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const save = (links: AircraftRecords['links']) =>
    run(async () => {
      await setLinks({ aircraftId: aircraft._id as Id<'aircraftAssets'>, links });
      setAdding(false);
      setName('');
      setUrl('');
    });
  const add = (event: FormEvent) => {
    event.preventDefault();
    void save([...aircraft.links, { name, url }]);
  };

  return (
    <div className={adding ? 'space-y-2' : '-my-2 space-y-1'}>
      {aircraft.links.length ? (
        <ul className="space-y-1">
          {aircraft.links.map((link, i) => (
            <li key={i} className="flex items-center justify-between gap-3">
              <a
                href={link.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-9 min-w-0 items-center gap-1.5 underline underline-offset-2"
              >
                <span className="truncate">{link.name}</span>
                <FiExternalLink className="shrink-0" aria-hidden />
              </a>
              <button
                type="button"
                disabled={busy}
                aria-label={`Remove the link to ${link.name}`}
                className={textButton}
                onClick={() => void save(aircraft.links.filter((_, n) => n !== i))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {adding ? (
        <form onSubmit={add} className="space-y-2">
          <Labeled label="Name">
            <input
              value={name}
              maxLength={60}
              placeholder="Bluetail"
              onChange={(e) => setName(e.target.value)}
              className={area}
            />
          </Labeled>
          <Labeled label="Web address of this aircraft’s records">
            <input
              value={url}
              inputMode="url"
              onChange={(e) => setUrl(e.target.value)}
              className={area}
            />
          </Labeled>
          <div className="flex gap-2">
            <Button type="submit" size="sm" className="min-h-11" disabled={busy || !name || !url}>
              Save link
            </Button>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              className="min-h-11"
              onClick={() => setAdding(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : aircraft.links.length < 6 ? (
        <button type="button" className={textButton} onClick={() => setAdding(true)}>
          {aircraft.links.length ? 'Add another link' : 'Link to where they are kept'}
        </button>
      ) : null}
      <Problem>{error}</Problem>
    </div>
  );
}
