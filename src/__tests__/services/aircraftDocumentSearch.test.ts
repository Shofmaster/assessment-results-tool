import { beforeEach, describe, expect, it, vi } from 'vitest';

const search = vi.hoisted(() => vi.fn());
vi.mock('../../services/driveSearchIntegration', () => ({ searchProjectDocuments: search }));

import { searchForAircraft } from '../../services/aircraftDocumentSearch';

const convex = (query: () => Promise<unknown>) => ({ query: vi.fn(query), action: vi.fn(), mutation: vi.fn() }) as never;
const chunk = (documentId: string) => ({ documentId, text: 't' });

describe('searchForAircraft', () => {
  beforeEach(() => {
    search.mockReset().mockResolvedValue({
      chunks: [chunk('other'), chunk('mine'), chunk('shared')],
      documents: [{ documentId: 'other' }, { documentId: 'mine' }],
    });
  });

  it("removes other aircraft's manuals", async () => {
    const r = await searchForAircraft(convex(async () => ['other']), 'a1', { projectId: 'p', query: 'q', topK: 2 });
    expect(r.chunks.map((c) => c.documentId)).toEqual(['mine', 'shared']);
    expect(r.documents.map((d) => d.documentId)).toEqual(['mine']);
  });

  it('fails instead of searching unscoped when the scope cannot be read', async () => {
    const broken = convex(async () => {
      throw new Error('offline');
    });
    await expect(searchForAircraft(broken, 'a1', { projectId: 'p', query: 'q' })).rejects.toThrow('offline');
    expect(search).not.toHaveBeenCalled();
  });
});
