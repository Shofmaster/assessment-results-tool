import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { buildProjectRecordsZip, exportFilePath, toCsv } from '../../utils/projectRecordsExport';

afterEach(() => vi.unstubAllGlobals());

describe('toCsv', () => {
  it('uses every column seen and quotes what needs quoting', () => {
    expect(toCsv([{ a: 'x, "y"', b: 1 }, { c: ['p'] }])).toBe('a,b,c\r\n"x, ""y""",1,\r\n,,"[""p""]"');
  });

  it('does not let typed text run as a formula, and leaves numbers alone', () => {
    expect(toCsv([{ a: '=1+1', b: -5 }])).toBe("a,b\r\n'=1+1,-5");
  });
});

it('keeps files with the same name apart and drops path characters', () => {
  expect(exportFilePath({ table: 'documents', recordId: 'd1', name: '../a/scan.pdf' })).toBe(
    'files/documents/d1_.._a_scan.pdf',
  );
});

it('zips every page and says which files are missing', async () => {
  const file = (recordId: string, url: string | null) => ({ table: 'documents', recordId, name: 'scan.pdf', url });
  const pages = [
    { tables: [{ table: 'logbookEntries', rows: [{ _id: 'l1' }] }], files: [], next: { step: 0, cursor: 'c' } },
    {
      tables: [{ table: 'logbookEntries', rows: [{ _id: 'l2' }] }],
      files: [file('ok', 'https://files/ok'), file('bad', 'https://files/bad'), file('none', null)],
      next: null,
    },
  ];
  const query = vi.fn(async () => pages.shift());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => ({
      ok: url.endsWith('ok'),
      status: 404,
      arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
    })),
  );

  const result = await buildProjectRecordsZip({ query } as any, 'p1');

  expect(query).toHaveBeenLastCalledWith(expect.anything(), { projectId: 'p1', step: 0, cursor: 'c' });
  expect(result).toMatchObject({ records: 2, files: 1, missingFiles: 2 });
  const zip = await JSZip.loadAsync(result.blob);
  expect(JSON.parse(await zip.file('json/logbookEntries.json')!.async('string'))).toHaveLength(2);
  expect(zip.file('files/documents/ok_scan.pdf')).not.toBeNull();
  expect(await zip.file('FILES NOT INCLUDED.txt')!.async('string')).toContain('bad_scan.pdf');
});
