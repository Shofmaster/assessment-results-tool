import type { FederatedSearchResult } from './driveSearchService';
import type { SearchProjectArgs } from './driveSearchIntegration';

/** Passages kept for the parts catalogue, so a long maintenance manual cannot crowd it out. */
export const PARTS_PASSAGES = 5;

/** Which of these manuals are parts catalogues (IPC). */
export function partsCatalogueIds(
  manuals: Array<{ documentId: string; publicationType?: string }>
): string[] {
  return manuals.filter((m) => m.publicationType === 'parts_catalog').map((m) => m.documentId);
}

/**
 * Searches the parts catalogues on their own as well as the other manuals.
 * A catalogue page is mostly numbers, so it ranks below prose about the same fault.
 */
export async function searchManualsAndParts(
  search: (args: SearchProjectArgs) => Promise<FederatedSearchResult>,
  args: SearchProjectArgs,
  parts: { documentIds: string[]; query: string }
): Promise<FederatedSearchResult> {
  const catalogues = new Set(parts.documentIds);
  const all = args.documentIds ?? [];
  const others = all.filter((id) => !catalogues.has(id));
  const wanted = all.filter((id) => catalogues.has(id));
  if (!others.length || !wanted.length) return search(args);

  const within = (documentIds: string[]) => ({
    documentIds,
    ...(args.driveDocumentIds ? { driveDocumentIds: documentIds } : {}),
  });
  const topK = args.topK ?? 12;
  const [manuals, catalogue] = await Promise.all([
    search({ ...args, ...within(others), topK: Math.max(1, topK - PARTS_PASSAGES) }),
    search({
      ...args,
      ...within(wanted),
      query: `${parts.query}\nillustrated parts catalog part number`,
      topK: PARTS_PASSAGES,
    }),
  ]);
  const meta = manuals.meta?.driveUnavailable ? manuals.meta : (catalogue.meta ?? manuals.meta);
  return {
    chunks: [...manuals.chunks, ...catalogue.chunks],
    documents: [...manuals.documents, ...catalogue.documents],
    ...(meta ? { meta } : {}),
  };
}
