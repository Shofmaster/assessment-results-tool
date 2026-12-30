import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { FiCheck } from 'react-icons/fi';
import type { Id } from '../../../convex/_generated/dataModel';
import {
  useBillingEntitlements,
  useCompaniesForCurrentUser,
  useCompanyFeaturePolicyByProject,
  useListWhereCanManageProjectsCompanies,
  useCreateCompany,
  useCreateProject,
  useCurrentDbUser,
  useIsAerogapEmployee,
  useLogbookAccess,
  useProject,
  useProjects,
  useUpsertCompanyFeaturePolicy,
  useUpsertUserSettings,
  useUserSettings,
} from '../../hooks/useConvexData';
import { useAircraftAssetsForLibrary } from '../../hooks/useLibraryConvexData';
import { useAppStore } from '../../store/appStore';
import { quiet, useRun } from '../squawk/flowHelpers';
import { Labeled, Problem } from '../squawk/flowUi';
import { Button, GlassCard, Input, ProjectGate } from '../ui';

type Row = { _id: string; name: string };
type Step = 'company' | 'project' | 'aircraft-on' | 'aircraft';

const STEPS: Array<[Step, string]> = [
  ['company', 'Name your company'],
  ['project', 'Name your project'],
  ['aircraft-on', 'Turn on aircraft and squawks'],
  ['aircraft', 'Add your first aircraft'],
];

/**
 * Everything a new shop needs before Home has anything to show, in one place.
 * It shows only what this person may do; the rest says who to ask. Gone once
 * the project has an aircraft, or the shop has chosen to leave aircraft off.
 */
export default function ShopSetup() {
  const projectId = useAppStore((s) => s.activeProjectId);
  const user = useCurrentDbUser();
  const isStaff = useIsAerogapEmployee();
  const settings = useUserSettings();
  const companies = useCompaniesForCurrentUser() as Row[] | undefined;
  const managed = useListWhereCanManageProjectsCompanies() as Row[] | undefined;
  const projects = useProjects() as Array<{ _id: string; companyId?: string }> | undefined;
  const project = useProject(projectId ?? undefined) as { companyId?: string } | null | undefined;
  const policy = useCompanyFeaturePolicyByProject(projectId ?? undefined) as
    | { logbookEnabled?: boolean }
    | null
    | undefined;
  const access = useLogbookAccess();
  const billing = useBillingEntitlements();
  const fleet = useAircraftAssetsForLibrary(projectId ?? undefined) as unknown[] | undefined;

  if (!user || settings === undefined || !companies || !managed || !projects) return null;

  if (!projectId) {
    const scoped = isStaff ? String(settings?.activeCompanyId ?? '') : '';
    const mine = isStaff ? companies : managed;
    const company = mine.find((c) => c._id === scoped) ?? mine[0];
    // Projects exist, so the menu has something to choose from.
    const some = isStaff
      ? projects.some((p) => company && p.companyId === company._id)
      : projects.length > 0;
    if (some) {
      return (
        <ProjectGate hint="Choose one from the menu to see your shop's software, aircraft and due items." />
      );
    }
    if (isStaff && !company) return <Card now="company" form={<NameCompany />} />;
    if (!isStaff && !company && companies.length > 0) {
      return (
        <Card
          now="project"
          form={<Ask>Ask a company admin at {companies[0].name} to add a project for you.</Ask>}
        />
      );
    }
    return (
      <Card
        now="project"
        skip={company ? undefined : 'company'}
        form={<NameProject companyId={company?._id} companyName={company?.name} />}
      />
    );
  }

  if (!access.ready || project === undefined || policy === undefined || !fleet) return null;
  if (!access.enabled) {
    // Off on purpose, or decided by the plan the shop pays for.
    if (policy?.logbookEnabled === false || billing === undefined || billing?.enforcementEnabled) {
      return null;
    }
    const companyId = project?.companyId;
    const canTurnOn = Boolean(
      companyId && (isStaff || managed.some((c) => c._id === String(companyId)))
    );
    return (
      <Card
        now="aircraft-on"
        skip={companyId ? undefined : 'company'}
        form={
          canTurnOn ? (
            <TurnOn companyId={String(companyId)} />
          ) : (
            <Ask>
              Aircraft, squawks and due lists are off.{' '}
              {companyId ? 'A company admin' : 'Your AeroGap contact'} can turn on the Logbook
              module.
            </Ask>
          )
        }
      />
    );
  }
  if (fleet.length > 0) return null;
  return (
    <Card
      now="aircraft"
      skip={project?.companyId ? undefined : 'company'}
      form={
        <Link
          to="/fleet?add=1"
          className="inline-flex min-h-11 items-center rounded-xl bg-gradient-to-r from-sky-700 to-sky-600 px-4 font-semibold text-white [.theme-light_&]:from-sky [.theme-light_&]:to-sky-light"
        >
          Add an aircraft
        </Link>
      }
    />
  );
}

function Card({ now, skip, form }: { now: Step; skip?: Step; form: ReactNode }) {
  const steps = STEPS.filter(([id]) => id !== skip);
  const at = steps.findIndex(([id]) => id === now);
  return (
    <GlassCard padding="sm">
      <h2 className="font-semibold text-white">Set up your shop</h2>
      <ol className="mt-3 space-y-3">
        {steps.map(([id, label], i) => (
          <li key={id} aria-current={i === at ? 'step' : undefined} className="flex gap-3">
            <span
              aria-hidden
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs text-white ${
                i <= at ? 'border-sky-light bg-sky/25' : 'border-white/20'
              }`}
            >
              {i < at ? <FiCheck /> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className={i === at ? 'font-semibold text-white' : 'text-white/70'}>
                {label}
                {i < at ? <span className="sr-only"> (done)</span> : null}
              </p>
              {i === at ? <div className="mt-2 max-w-md">{form}</div> : null}
            </div>
          </li>
        ))}
      </ol>
    </GlassCard>
  );
}

function Ask({ children }: { children: ReactNode }) {
  return <p className="text-sm text-white">{children}</p>;
}

function NameForm({
  label,
  button,
  onSave,
}: {
  label: string;
  button: string;
  onSave: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const { busy, error, run } = useRun();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) void run(() => onSave(name.trim()));
  };
  return (
    <form onSubmit={submit} className="space-y-2">
      <Labeled label={label}>
        <Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
      </Labeled>
      <Button type="submit" className="min-h-11 text-white" disabled={busy || !name.trim()}>
        {busy ? 'Saving…' : button}
      </Button>
      <Problem>{error}</Problem>
    </form>
  );
}

function NameCompany() {
  const createCompany = useCreateCompany();
  const saveSettings = useUpsertUserSettings();
  return (
    <NameForm
      label="Company name"
      button="Create company"
      onSave={async (name) => {
        const id = await createCompany({ name });
        await saveSettings({ activeCompanyId: id });
      }}
    />
  );
}

function NameProject({ companyId, companyName }: { companyId?: string; companyName?: string }) {
  const createProject = useCreateProject();
  const saveSettings = useUpsertUserSettings();
  const setActiveProjectId = useAppStore((s) => s.setActiveProjectId);
  return (
    <>
      <p className={`mb-2 ${quiet}`}>
        A project holds one shop or fleet: its aircraft, records and manuals
        {companyName ? `. It goes under ${companyName}` : ''}.
      </p>
      <NameForm
        label="Project name"
        button="Create project"
        onSave={async (name) => {
          const id = await createProject({ name, companyId: companyId as Id<'companies'> | undefined });
          await saveSettings({
            activeProjectId: id,
            ...(companyId ? { activeCompanyId: companyId as Id<'companies'> } : {}),
          });
          setActiveProjectId(String(id));
        }}
      />
    </>
  );
}

function TurnOn({ companyId }: { companyId: string }) {
  const savePolicy = useUpsertCompanyFeaturePolicy();
  const { busy, error, run } = useRun();
  const set = (on: boolean) =>
    void run(async () => {
      await savePolicy({ companyId: companyId as Id<'companies'>, logbookEnabled: on });
    });
  return (
    <div className="space-y-2">
      <p className={quiet}>
        This is the Logbook module. It turns on for everyone in the company, and you can change it
        later in Company Admin.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11 text-white" disabled={busy} onClick={() => set(true)}>
          Turn on
        </Button>
        <Button variant="ghost" className="min-h-11" disabled={busy} onClick={() => set(false)}>
          We don’t need it
        </Button>
      </div>
      <Problem>{error}</Problem>
    </div>
  );
}
