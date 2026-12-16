import { useEffect, useState } from 'react';
import { useCreateAircraftAsset, useIsLogbookEnabled } from '../../hooks/useConvexData';
import { useAircraftTypes } from '../../hooks/useLibraryConvexData';
import { fetchFaaRegistryViaApi, type FaaRegistryAircraft } from '../../services/faaRegistryLookup';
import { modelMatches, normalizeSerial } from '../../services/jobScan/aircraftIdentity';
import { Button } from '../ui';

type Lookup =
  | { state: 'loading' }
  | { state: 'found'; aircraft: FaaRegistryAircraft }
  | { state: 'missing' };

type AircraftTypeRow = { _id: string; name: string; model?: string };

/**
 * A tail that is not in the project. Looks it up in the FAA registry and offers
 * to add it, linked to an aircraft type so that type's manuals apply at once.
 */
export default function UnknownAircraft({
  projectId,
  tailNumber,
  serialSeen,
  onAdded,
}: {
  projectId: string;
  tailNumber: string;
  serialSeen: string;
  onAdded: (aircraftId: string) => void;
}) {
  const types = useAircraftTypes(projectId) as AircraftTypeRow[] | undefined;
  const createAircraft = useCreateAircraftAsset();
  const canAdd = useIsLogbookEnabled();
  const isUsTail = /^N\d/.test(tailNumber);
  const [lookup, setLookup] = useState<Lookup>(
    isUsTail ? { state: 'loading' } : { state: 'missing' }
  );
  const [pickedType, setPickedType] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isUsTail) return;
    const abort = new AbortController();
    fetchFaaRegistryViaApi(tailNumber, abort.signal)
      .then((found) =>
        setLookup(found ? { state: 'found', aircraft: found } : { state: 'missing' })
      )
      .catch(() => {
        if (!abort.signal.aborted) setLookup({ state: 'missing' });
      });
    return () => abort.abort();
  }, [isUsTail, tailNumber]);

  const registry = lookup.state === 'found' ? lookup.aircraft : null;
  const matching = registry?.model
    ? (types ?? []).filter((t) => modelMatches(`${t.name} ${t.model ?? ''}`, registry.model))
    : [];
  const typeId = pickedType ?? (matching.length === 1 ? matching[0]._id : '');
  const serialDiffers = Boolean(
    registry?.serial &&
    serialSeen &&
    normalizeSerial(registry.serial) !== normalizeSerial(serialSeen)
  );

  const add = async () => {
    if (!registry) return;
    setSaving(true);
    setError(null);
    try {
      const id = await createAircraft({
        projectId: projectId as never,
        tailNumber: registry.tailNumber,
        make: registry.make,
        model: registry.model,
        serial: registry.serial,
        year: registry.year,
        ...(typeId ? { aircraftTypeId: typeId as never } : {}),
      });
      onAdded(String(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The aircraft could not be added.');
      setSaving(false);
    }
  };

  return (
    <div>
      <p className="font-semibold text-white">{tailNumber} is not in this project.</p>
      {lookup.state === 'loading' ? (
        <p className="mt-1 text-sm text-white/80">Checking the FAA registry…</p>
      ) : registry ? (
        <>
          <p className="mt-1 text-sm text-white/90">
            FAA registry: {[registry.year, registry.make, registry.model].filter(Boolean).join(' ')}
            {registry.serial ? `, S/N ${registry.serial}` : ''}
          </p>
          {serialDiffers ? (
            <p className="mt-2 text-sm font-medium text-amber-200 [.theme-light_&]:text-amber-800">
              The camera read serial {serialSeen}, which does not match. Check the tail number
              before adding it.
            </p>
          ) : null}
          {canAdd ? (
            <>
              {types?.length ? (
                <label className="mt-3 block text-sm text-white/80">
                  Use manuals for
                  <select
                    value={typeId}
                    onChange={(e) => setPickedType(e.target.value)}
                    className="mt-1 min-h-12 w-full rounded-xl border border-white/20 bg-navy-900 px-3 text-base text-white"
                  >
                    <option value="">No aircraft type yet</option>
                    {types.map((t) => (
                      <option key={t._id} value={t._id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <Button
                className="mt-3 min-h-12 text-white"
                loading={saving}
                onClick={() => void add()}
              >
                Add {registry.tailNumber}
              </Button>
            </>
          ) : (
            <p className="mt-2 text-sm text-white/80">
              Ask an administrator to add it to this project.
            </p>
          )}
        </>
      ) : (
        <p className="mt-1 text-sm text-white/80">
          No registry details found. Check the tail number, or add the aircraft from the Logbook
          page.
        </p>
      )}
      {error ? (
        <p role="alert" className="mt-2 text-sm text-rose-300 [.theme-light_&]:text-rose-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
