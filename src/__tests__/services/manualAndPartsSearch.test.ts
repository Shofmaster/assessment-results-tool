import { expect, it, vi } from 'vitest';
import type { SearchProjectArgs } from '../../services/driveSearchIntegration';
import type { FederatedSearchResult } from '../../services/driveSearchService';
import {
  PARTS_PASSAGES,
  partsCatalogueIds,
  searchManualsAndParts,
} from '../../services/manualAndPartsSearch';

const search = () =>
  vi.fn(
    async (args: SearchProjectArgs) =>
      ({
        chunks: (args.documentIds ?? []).map((documentId) => ({ documentId })),
        documents: [],
      }) as unknown as FederatedSearchResult
  );

it('picks out the parts catalogues', () => {
  expect(
    partsCatalogueIds([
      { documentId: 'mm', publicationType: 'maintenance_manual' },
      { documentId: 'ipc', publicationType: 'parts_catalog' },
      { documentId: 'old' },
    ])
  ).toEqual(['ipc']);
});

it('gives the parts catalogue its own passages, in both indexes', async () => {
  const run = search();
  const found = await searchManualsAndParts(
    run,
    {
      projectId: 'p',
      query: 'leak MEL AMM',
      documentIds: ['mm', 'ipc'],
      driveDocumentIds: ['mm', 'ipc'],
      topK: 16,
    },
    { documentIds: ['ipc'], query: 'leak' }
  );
  expect(found.chunks.map((c) => c.documentId)).toEqual(['mm', 'ipc']);
  expect(run.mock.calls.map(([a]) => [a.documentIds, a.driveDocumentIds, a.topK])).toEqual([
    [['mm'], ['mm'], 16 - PARTS_PASSAGES],
    [['ipc'], ['ipc'], PARTS_PASSAGES],
  ]);
  expect(run.mock.calls[1][0].query).not.toContain('MEL');
});

it('searches once, for every passage, when there is only one kind of manual', async () => {
  for (const ids of [['mm'], ['ipc']]) {
    const run = search();
    const args = { projectId: 'p', query: 'leak', documentIds: ids, topK: 16 };
    await searchManualsAndParts(run, args, { documentIds: ['ipc'], query: 'leak' });
    expect(run.mock.calls).toEqual([[args]]);
  }
});
