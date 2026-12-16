import { api } from '../../convex/_generated/api';
import { searchProjectDocuments, type SearchProjectArgs } from './driveSearchIntegration';
import type { FederatedSearchResult } from './driveSearchService';

/** Extra passages requested, so dropping other aircraft's still leaves enough. */
const OVERFETCH = 3;

/**
 * Project search with manuals that belong only to other aircraft removed.
 * Throws when the aircraft's scope cannot be read: an unscoped result would look
 * the same to the mechanic but could be another aircraft's data.
 */
export async function searchForAircraft(
  convex: Parameters<typeof searchProjectDocuments>[0],
  aircraftId: string,
  args: SearchProjectArgs
): Promise<FederatedSearchResult> {
  const others = new Set(
    (
      (await convex.query(api.technicalPublications.listOtherAircraftDocumentIds, {
        projectId: args.projectId,
        aircraftId,
      })) as string[]
    ).map(String)
  );
  if (others.size === 0) return searchProjectDocuments(convex, args);
  const topK = args.topK ?? 12;
  const found = await searchProjectDocuments(convex, { ...args, topK: topK * OVERFETCH });
  return {
    ...found,
    chunks: found.chunks.filter((c) => !others.has(String(c.documentId))).slice(0, topK),
    documents: found.documents.filter((d) => !others.has(String(d.documentId))),
  };
}
