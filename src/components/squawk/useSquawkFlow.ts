import { useCallback, useEffect, useRef, useState } from 'react';
import { useConvex, useMutation } from 'convex/react';
import { api } from '../../../convex/_generated/api';
import type { Id } from '../../../convex/_generated/dataModel';
import { useQuery } from '../../hooks/useConvexQueryNoThrow';
import { searchForAircraft } from '../../services/aircraftDocumentSearch';
import { scopeListedManuals } from '../../services/jobScan/manualScope';
import { partsCatalogueIds, searchManualsAndParts } from '../../services/manualAndPartsSearch';
import type { ScanPublication } from '../../services/jobScan/types';
import type { Flow, FlowSquawk, Passage, PastFix, SavedFlow } from '../../services/squawkFlow';

const SAVE_AFTER_MS = 700;
const PASSAGES = 10;

export interface LoadedSquawk extends FlowSquawk {
  _id: string;
  projectId: string;
  source: string;
  status: string;
  aircraft: FlowSquawk['aircraft'] & { _id: string };
  flow: SavedFlow | null;
  otherPerson: { name: string; at: string } | null;
}

/** One squawk being worked. Typing is saved as it happens, field by field. */
export function useSquawkFlow(id: string) {
  const discrepancyId = id as Id<'aircraftDiscrepancies'>;
  const squawk = useQuery(api.squawkFlow.get, { discrepancyId }) as LoadedSquawk | null | undefined;
  const past = useQuery(api.squawkFlow.past, squawk ? { discrepancyId } : 'skip') as
    | PastFix[]
    | undefined;
  const saveFlow = useMutation(api.squawkFlow.save);
  const convex = useConvex();

  // What was typed here and is not on the server yet.
  const [edits, setEdits] = useState<Flow>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const editsRef = useRef<Flow>({});
  const savedRef = useRef<Flow>({});
  useEffect(() => {
    savedRef.current = squawk?.flow ?? {};
  }, [squawk?.flow]);

  /** Pass a function when the change follows a wait, so it builds on what is there by then. */
  const change = useCallback((patch: Flow | ((latest: Flow) => Flow)) => {
    const next =
      typeof patch === 'function' ? patch({ ...savedRef.current, ...editsRef.current }) : patch;
    editsRef.current = { ...editsRef.current, ...next };
    setEdits(editsRef.current);
  }, []);

  const flush = useCallback(async () => {
    const sent = editsRef.current;
    if (Object.keys(sent).length === 0) return;
    try {
      await saveFlow({ discrepancyId, changes: sent });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Check your connection.');
      throw err;
    }
    setSaveError(null);
    // Anything typed while that was on its way stays, for the next save.
    editsRef.current = Object.fromEntries(
      Object.entries(editsRef.current).filter(([k, v]) => v !== sent[k as keyof Flow])
    ) as Flow;
    setEdits(editsRef.current);
  }, [discrepancyId, saveFlow]);

  useEffect(() => {
    if (Object.keys(edits).length === 0) return;
    const timer = window.setTimeout(() => void flush().catch(() => {}), SAVE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [edits, flush]);
  useEffect(() => () => void flush().catch(() => {}), [flush]);
  const unsaved = Object.keys(edits).length > 0;
  useEffect(() => {
    if (!unsaved) return;
    // Closing the window now would lose the last thing typed, so the browser asks first.
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unsaved]);

  /**
   * Passages from this aircraft's manuals, chosen as Ask chooses them. Manuals linked
   * to nothing count only when their model or part number matches.
   */
  const findPassages = async (): Promise<{ passages: Passage[]; note: string }> => {
    if (!squawk) return { passages: [], note: '' };
    const { aircraft, projectId } = squawk;
    try {
      const listed = (await convex.query(api.technicalPublications.listByAircraft, {
        projectId: projectId as Id<'projects'>,
        aircraftId: aircraft._id as Id<'aircraftAssets'>,
      })) as ScanPublication[];
      const { manuals, unassigned } = scopeListedManuals(listed, aircraft, squawk.partNumbers);
      if (manuals.length === 0) {
        const skipped = unassigned.length
          ? ` ${unassigned.length} not linked to any aircraft ${unassigned.length === 1 ? 'was' : 'were'} not searched.`
          : '';
        return {
          passages: [],
          note: `No manuals are linked to ${aircraft.tailNumber} in your Library, so these are general practice.${skipped}`,
        };
      }
      const documentIds = manuals.map((m) => m.documentId);
      const query = [squawk.description, squawk.ataChapter, ...(squawk.partNumbers ?? [])]
        .filter(Boolean)
        .join(' ');
      // The parts catalogue gets passages of its own, as in Ask, or the manual crowds it out.
      const { chunks } = await searchManualsAndParts(
        (args) => searchForAircraft(convex, aircraft._id, args),
        { projectId, query, documentIds, driveDocumentIds: documentIds, topK: PASSAGES },
        { documentIds: partsCatalogueIds(manuals), query }
      );
      return {
        passages: chunks.map((c) => ({
          documentId: String(c.documentId),
          docName: c.docName,
          text: c.text,
        })),
        note:
          chunks.length === 0
            ? 'Nothing in your manuals matched, so these are general practice.'
            : '',
      };
    } catch {
      return {
        passages: [],
        note: 'Your manuals could not be searched just now, so these are general practice.',
      };
    }
  };

  return {
    squawk,
    past,
    flow: { ...squawk?.flow, ...edits } as Flow,
    unsaved,
    saveError,
    change,
    flush,
    findPassages,
  };
}

export type SquawkFlowState = ReturnType<typeof useSquawkFlow>;
