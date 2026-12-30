import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useLogbookAccess } from '../../hooks/useConvexData';
import { useAircraftAssetsForLibrary } from '../../hooks/useLibraryConvexData';
import type { ScanAircraft } from '../../services/jobScan/types';
import { useAppStore } from '../../store/appStore';
import { GlassCard, PageHeader, ProjectGate } from '../ui';
import { area, quiet } from './flowHelpers';
import { Labeled } from './flowUi';
import SquawkFlow from './SquawkFlow';
import StartSquawk from './StartSquawk';

/** `/squawk/new` writes one down; `/squawk/:id` works it. */
export default function SquawkPage() {
  const { id } = useParams();
  const projectId = useAppStore((s) => s.activeProjectId);
  return (
    <div className="mx-auto w-full max-w-3xl p-4 sm:p-6 lg:p-8">
      <PageHeader
        variant="compact"
        title={id ? 'Squawk' : 'New squawk'}
        actions={
          <Link
            to="/fleet?tab=discrepancies"
            className="text-sm text-sky-lighter underline-offset-2 hover:underline [.theme-light_&]:text-sky-700"
          >
            All squawks
          </Link>
        }
      />
      {id ? (
        <GlassCard padding="sm">
          <SquawkFlow key={id} id={id} />
        </GlassCard>
      ) : projectId ? (
        <NewSquawk key={projectId} projectId={projectId} />
      ) : (
        <ProjectGate hint="Choose one from the menu first, so the squawk goes on the right aircraft." />
      )}
    </div>
  );
}

function NewSquawk({ projectId }: { projectId: string }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const fleet = useAircraftAssetsForLibrary(projectId) as ScanAircraft[] | undefined;
  const [picked, setPicked] = useState<string | null>(null);
  const access = useLogbookAccess();

  if (!fleet || !access.ready) return <p className={quiet}>Loading aircraft…</p>;
  if (fleet.length === 0 && !access.enabled) {
    return (
      <p className="text-white">
        Aircraft and squawks are off for your shop.{' '}
        <Link to="/splash" className="underline">
          Home
        </Link>{' '}
        shows how to turn them on.
      </p>
    );
  }
  if (fleet.length === 0) {
    return (
      <p className="text-white">
        Add an aircraft in{' '}
        <Link to="/fleet?add=1" className="underline">
          Fleet
        </Link>{' '}
        first.
      </p>
    );
  }
  const wanted = picked ?? params.get('aircraft') ?? (fleet.length === 1 ? fleet[0]._id : '');
  const aircraftId = fleet.some((a) => a._id === wanted) ? wanted : '';
  return (
    <GlassCard padding="sm" className="space-y-4">
      <Labeled label="Aircraft">
        <select
          value={aircraftId}
          onChange={(e) => setPicked(e.target.value)}
          className={`${area} min-h-11`}
        >
          <option value="">Choose an aircraft</option>
          {fleet.map((a) => (
            <option key={a._id} value={a._id}>
              {[a.tailNumber, a.make, a.model].filter(Boolean).join(' ')}
            </option>
          ))}
        </select>
      </Labeled>
      <StartSquawk
        projectId={projectId}
        aircraftId={aircraftId || null}
        onStarted={(id) => void navigate(`/squawk/${id}`, { replace: true })}
      />
    </GlassCard>
  );
}
