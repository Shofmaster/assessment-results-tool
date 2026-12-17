import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { FiCamera, FiMessageSquare, FiPlus, FiSunset } from 'react-icons/fi';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { FEATURE_KEYS } from '../../config/featureKeys';
import { useIsFeatureEnabled, useIsLogbookEnabled } from '../../hooks/useConvexData';
import { useQuery } from '../../hooks/useConvexQueryNoThrow';
import { useAppStore } from '../../store/appStore';
import { MONTH_DAY_YEAR, showDate } from '../../utils/dates';
import ComingDueCard from '../dashboard/ComingDueCard';
import UnreadHandovers from '../handover/UnreadHandovers';
import { Button, GlassCard, Input, PageHeader, ProjectGate } from '../ui';
import NeedsAttention from './NeedsAttention';
import ShopSoftware from './ShopSoftware';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const shortDate = (value: string) => showDate(value, MONTH_DAY_YEAR);

/**
 * What the shop opens in the morning: its software, the aircraft in work, what
 * is due, and somewhere to ask a question.
 */
export default function ShopHome() {
  const projectId = useAppStore((s) => s.activeProjectId);
  const fleetOn = useIsLogbookEnabled();
  const navigate = useNavigate();
  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Today"
        subtitle={new Date().toLocaleDateString(undefined, {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
        })}
        className="!mb-0"
        actions={
          fleetOn && projectId ? (
            <Button
              variant="secondary"
              className="min-h-11"
              icon={<FiSunset aria-hidden />}
              onClick={() => void navigate('/handover')}
            >
              Hand over shift
            </Button>
          ) : null
        }
      />
      <AskBox />
      {projectId ? (
        <>
          {fleetOn ? (
            <>
              <UnreadHandovers key={`handover-${projectId}`} projectId={projectId} />
              <NeedsAttention key={`attention-${projectId}`} projectId={projectId} />
            </>
          ) : null}
          <ShopSoftware key={projectId} projectId={projectId} />
          <ShopDay projectId={projectId} />
        </>
      ) : (
        <ProjectGate hint="Choose one from the menu to see your shop's software, aircraft and due items." />
      )}
    </div>
  );
}

function AskBox() {
  const navigate = useNavigate();
  const [question, setQuestion] = useState('');
  const ask = (event: FormEvent) => {
    event.preventDefault();
    const askQuery = question.trim();
    void navigate('/ask', askQuery ? { state: { askQuery, autoSubmit: true } } : undefined);
  };
  return (
    <form onSubmit={ask} className="flex flex-col gap-2 sm:flex-row">
      <div className="min-w-0 flex-1">
        <Input
          aria-label="Ask a question"
          placeholder="Ask about a squawk, a procedure or a record"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          className="text-white [.theme-light_&]:!bg-white"
        />
      </div>
      <div className="flex gap-2">
        <Button type="submit" className="min-h-11 flex-1" icon={<FiMessageSquare aria-hidden />}>
          Ask
        </Button>
        <Button
          variant="secondary"
          className="min-h-11 flex-1 whitespace-nowrap"
          icon={<FiCamera aria-hidden />}
          onClick={() => void navigate('/scan')}
          type="button"
        >
          Use camera
        </Button>
      </div>
    </form>
  );
}

function ShopDay({ projectId }: { projectId: string }) {
  const navigate = useNavigate();
  const fleetOn = useIsLogbookEnabled();
  const scheduleOn = useIsFeatureEnabled(FEATURE_KEYS.SCHEDULE);
  const issuesOn = useIsFeatureEnabled(FEATURE_KEYS.ENTITY_ISSUES);
  const day = useQuery(api.shopHome.today, { projectId: projectId as Id<'projects'> }) as
    | {
        aircraft: Array<{
          aircraftId: string;
          tailNumber: string;
          open: number;
          deferred: number;
          latest: string;
          nextDeferralExpiry: string | null;
        }>;
        inProgress: Array<{
          _id: string;
          tailNumber: string;
          description: string;
          otherPerson: string | null;
        }>;
        waiting: Array<{
          _id: string;
          tailNumber: string;
          description: string;
          on: string;
          expected: string;
        }>;
        issueCount: number;
        issues: Array<{
          _id: string;
          title: string;
          severity: string;
          carNumber: string | null;
          dueDate: string | null;
        }>;
      }
    | undefined;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      {fleetOn ? (
        <Panel title="Aircraft in work" to="/fleet?tab=discrepancies" linkText="All squawks">
          {day?.inProgress.length ? (
            <ul aria-label="Squawks in work" className="mb-2 space-y-2">
              {day.inProgress.map((s) => (
                <li key={s._id}>
                  <Link
                    to={`/squawk/${s._id}`}
                    className="block rounded-lg bg-white/5 px-3 py-2.5 transition-colors hover:bg-white/10"
                  >
                    <span className="block text-sm font-semibold text-white">
                      {s.otherPerson
                        ? `${s.tailNumber}, last worked by ${s.otherPerson}`
                        : `Carry on with ${s.tailNumber}`}
                    </span>
                    <span className="block truncate text-sm text-white/70">{s.description}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          {day?.waiting.length ? (
            <ul aria-label="Squawks waiting on something" className="mb-2 space-y-2">
              {day.waiting.map((s) => (
                <li key={s._id}>
                  <Link
                    to={`/squawk/${s._id}`}
                    className="block rounded-lg border border-dashed border-white/20 px-3 py-2.5 transition-colors hover:bg-white/10"
                  >
                    <span className="block text-sm font-semibold text-white">
                      {s.tailNumber} is waiting on {s.on}
                      {s.expected ? `, expected ${shortDate(s.expected)}` : ''}
                    </span>
                    <span className="block truncate text-sm text-white/70">{s.description}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          {!day ? (
            <Note>Loading…</Note>
          ) : day.aircraft.length === 0 ? (
            <Note>No open squawks on any aircraft.</Note>
          ) : (
            <ul className="divide-y divide-white/10">
              {day.aircraft.slice(0, 8).map((a) => (
                <li key={a.aircraftId}>
                  <Row to={`/fleet?tab=discrepancies&tail=${a.aircraftId}`}>
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="font-semibold text-white">{a.tailNumber}</span>
                      <span className="text-xs text-white/70">
                        {[a.open && `${a.open} open`, a.deferred && `${a.deferred} deferred`]
                          .filter(Boolean)
                          .join(', ')}
                      </span>
                    </span>
                    <span className="block truncate text-sm text-white/70">{a.latest}</span>
                    {a.nextDeferralExpiry ? (
                      <span className="block text-xs text-amber-200 [.theme-light_&]:text-amber-800">
                        Deferral expires {shortDate(a.nextDeferralExpiry)}
                      </span>
                    ) : null}
                  </Row>
                </li>
              ))}
            </ul>
          )}
          {day && day.aircraft.length > 8 ? <Note>And {day.aircraft.length - 8} more.</Note> : null}
          <Button
            variant="ghost"
            className="mt-2 min-h-11 w-full"
            icon={<FiPlus aria-hidden />}
            onClick={() => void navigate('/squawk/new')}
          >
            New squawk
          </Button>
        </Panel>
      ) : null}

      {fleetOn || scheduleOn ? <ComingDueCard projectId={projectId} compact /> : null}

      {issuesOn ? (
        <Panel title="Open issues" to="/entity-issues" linkText="All issues">
          {!day ? (
            <Note>Loading…</Note>
          ) : day.issueCount === 0 ? (
            <Note>No open issues.</Note>
          ) : (
            <>
              <ul className="divide-y divide-white/10">
                {day.issues.map((i) => (
                  <li key={i._id}>
                    <Row to="/entity-issues">
                      <span className="block truncate text-sm text-white">{i.title}</span>
                      <span className="block text-xs text-white/70">
                        {[i.carNumber, i.severity, i.dueDate && `due ${shortDate(i.dueDate)}`]
                          .filter(Boolean)
                          .join(', ')}
                      </span>
                    </Row>
                  </li>
                ))}
              </ul>
              {day.issueCount > day.issues.length ? (
                <Note>{plural(day.issueCount, 'open issue')} in total.</Note>
              ) : null}
            </>
          )}
        </Panel>
      ) : null}
    </div>
  );
}

function Panel({
  title,
  to,
  linkText,
  children,
}: {
  title: string;
  to: string;
  linkText: string;
  children: ReactNode;
}) {
  return (
    <GlassCard padding="sm">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h2 className="font-semibold text-white">{title}</h2>
        <Link
          to={to}
          className="text-xs text-sky-lighter underline-offset-2 hover:underline [.theme-light_&]:text-sky-700"
        >
          {linkText}
        </Link>
      </div>
      {children}
    </GlassCard>
  );
}

function Row({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="-mx-2 block rounded-lg px-2 py-2.5 transition-colors hover:bg-white/5">
      {children}
    </Link>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="py-2 text-sm text-white/70">{children}</p>;
}
