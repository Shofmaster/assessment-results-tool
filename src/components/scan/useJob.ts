import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  useAircraftAssetsForLibrary,
  useTechnicalPublicationsByAircraft,
} from '../../hooks/useLibraryConvexData';
import { identifyAircraft, type IdentityResult } from '../../services/jobScan/aircraftIdentity';
import { manualLabel, scopeManuals } from '../../services/jobScan/manualScope';
import { addReading, describeFacts, EMPTY_FACTS } from '../../services/jobScan/screenReader';
import type { ScanAircraft, ScanPublication, ScreenReading } from '../../services/jobScan/types';

const DIAGNOSE = 'What is causing this, and what should I check first?';

type PendingIdentity = {
  identity:
    | Exclude<IdentityResult, { status: 'none' } | { status: 'certain' }>
    | {
        status: 'switch';
        candidates: ScanAircraft[];
      };
  reading: ScreenReading;
};

/**
 * One job: which aircraft it is, what has been read about it, and the manuals
 * that may answer it. Shared by the camera and the CMP side window so both
 * follow the same rules about never mixing aircraft.
 */
export function useJob(projectId: string) {
  const fleet = useAircraftAssetsForLibrary(projectId) as ScanAircraft[] | undefined;
  const [aircraftId, setAircraftId] = useState<string | null>(null);
  const [facts, setFacts] = useState(EMPTY_FACTS);
  const [pending, setPending] = useState<PendingIdentity | null>(null);
  const [includeUnassigned, setIncludeUnassigned] = useState(false);

  const aircraft = fleet?.find((a) => a._id === aircraftId) ?? null;
  const publications = useTechnicalPublicationsByAircraft(projectId, aircraft?._id) as
    | ScanPublication[]
    | undefined;

  const scope = useMemo(
    () =>
      aircraft && publications ? scopeManuals(publications, aircraft, facts.partNumbers) : null,
    [aircraft, publications, facts.partNumbers]
  );
  const askScope = useMemo(() => {
    if (!aircraft || !scope) return null;
    const used = includeUnassigned ? [...scope.manuals, ...scope.unassigned] : scope.manuals;
    const unassigned = new Set(scope.unassigned.map((p) => p.documentId));
    return {
      tailNumber: aircraft.tailNumber,
      strictDocuments: true,
      documentIds: [...new Set(used.map((p) => p.documentId))],
      partsDocumentIds: used
        .filter((p) => p.publicationType === 'parts_catalog')
        .map((p) => p.documentId),
      documentLabels: Object.fromEntries(
        used.map((p) => [
          p.documentId,
          unassigned.has(p.documentId)
            ? `${manualLabel(p)}, not linked to an aircraft`
            : manualLabel(p),
        ])
      ),
    };
  }, [aircraft, scope, includeUnassigned]);

  const selectAircraft = (next: ScanAircraft | null, from?: ScreenReading) => {
    setPending(null);
    if (next?._id !== aircraftId) {
      setIncludeUnassigned(false);
      // Facts gathered on one aircraft must not follow the mechanic to another.
      if (aircraftId) setFacts(from ? addReading(EMPTY_FACTS, from) : EMPTY_FACTS);
      else if (from) setFacts((f) => addReading(f, from));
    }
    setAircraftId(next?._id ?? null);
  };

  const applyToCurrent = (r: ScreenReading) => {
    if (!r.useful) return;
    const identity = identifyAircraft(r, fleet ?? []);
    if (identity.status === 'none') {
      setFacts((f) => addReading(f, r));
      return;
    }
    if (identity.status === 'certain') {
      if (!aircraftId) selectAircraft(identity.aircraft, r);
      else if (identity.aircraft._id === aircraftId) setFacts((f) => addReading(f, r));
      else
        setPending({ identity: { status: 'switch', candidates: [identity.aircraft] }, reading: r });
      return;
    }
    if (identity.status === 'confirm' && aircraftId) {
      if (identity.candidates.some((a) => a._id === aircraftId)) {
        setFacts((f) => addReading(f, r));
      } else {
        setPending({ identity: { status: 'switch', candidates: identity.candidates }, reading: r });
      }
      return;
    }
    // Held back from the job until the mechanic says which aircraft it belongs to.
    setPending({ identity, reading: r });
  };

  // A read takes seconds. Apply it to the aircraft chosen by then, not the one
  // chosen when it started, or a late result could switch aircraft unasked.
  const latest = useRef(applyToCurrent);
  useEffect(() => {
    latest.current = applyToCurrent;
  });
  const applyReading = useCallback((r: ScreenReading) => latest.current(r), []);

  const observation = describeFacts(facts);
  const quickQuestions = observation
    ? [
        ...(facts.problem || facts.faultCodes.length ? [{ text: DIAGNOSE, fullAnswer: true }] : []),
        ...facts.suggestedQuestions.map((text) => ({ text })),
      ]
    : [];

  return {
    projectId,
    fleet,
    aircraft,
    facts,
    pending,
    scope,
    askScope,
    includeUnassigned,
    setIncludeUnassigned,
    observation,
    quickQuestions,
    selectAircraft,
    applyReading,
    /** The mechanic picked one of the aircraft offered in `pending`. */
    confirmPending: (picked: ScanAircraft) => {
      if (!pending) return;
      if (picked._id === aircraftId) setFacts((f) => addReading(f, pending.reading));
      selectAircraft(picked, pending.reading);
    },
    dismissPending: () => setPending(null),
    /** The aircraft in `pending` was just added to the project. */
    confirmAdded: (id: string) => {
      if (!pending) return;
      const from = pending.reading;
      setFacts((f) => addReading(aircraftId ? EMPTY_FACTS : f, from));
      setIncludeUnassigned(false);
      setPending(null);
      setAircraftId(id);
    },
    /** A different record on the same aircraft: drop what the last one said. */
    clearFacts: () => setFacts(EMPTY_FACTS),
    reset: () => {
      setPending(null);
      setFacts(EMPTY_FACTS);
      setAircraftId(null);
      setIncludeUnassigned(false);
    },
  };
}

export type Job = ReturnType<typeof useJob>;
