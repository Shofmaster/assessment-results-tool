import type { ConvexReactClient } from 'convex/react';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';

type Row = Record<string, unknown>;
type ExportFile = { table: string; recordId: string; name: string; url: string | null };
type ExportPage = {
  tables: Array<{ table: string; rows: Row[] }>;
  files: ExportFile[];
  next: { step: number; cursor: string | null } | null;
};

/** Excel refuses cells longer than this; the JSON copy always has the full text. */
const MAX_CELL = 32_000;

export function toCsv(rows: Row[]): string {
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const cell = (value: unknown): string => {
    if (value === undefined || value === null) return '';
    let text = typeof value === 'object' ? JSON.stringify(value) : String(value);
    // A leading = + - @ would run as a formula when the sheet is opened.
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    text = text.slice(0, MAX_CELL);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [columns.map(cell).join(','), ...rows.map((row) => columns.map((c) => cell(row[c])).join(','))].join('\r\n');
}

/** Keeps each file's own name; the record id in front keeps two "scan.pdf" files apart. */
export function exportFilePath(file: Pick<ExportFile, 'table' | 'recordId' | 'name'>): string {
  // eslint-disable-next-line no-control-regex
  const name = file.name.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_').slice(-120);
  return `files/${file.table}/${file.recordId}_${name}`;
}

/**
 * A zip of everything that deleting the project would erase: each table as a
 * spreadsheet and as JSON, plus the stored files. Files that could not be
 * fetched are listed in the zip and counted, so nobody deletes the project
 * believing the copy is complete.
 */
export async function buildProjectRecordsZip(
  convex: Pick<ConvexReactClient, 'query'>,
  projectId: string,
): Promise<{ blob: Blob; records: number; files: number; missingFiles: number }> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const tables = new Map<string, Row[]>();
  const missing: string[] = [];
  let files = 0;

  let next: ExportPage['next'] = { step: 0, cursor: null };
  while (next) {
    const page: ExportPage = await convex.query(api.projectDeletion.exportRecordsPage, {
      projectId: projectId as Id<'projects'>,
      ...next,
    });
    for (const { table, rows } of page.tables) {
      if (rows.length > 0) tables.set(table, [...(tables.get(table) ?? []), ...rows]);
    }
    for (const file of page.files) {
      const path = exportFilePath(file);
      try {
        if (!file.url) throw new Error('not stored');
        const response = await fetch(file.url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        zip.file(path, await response.arrayBuffer());
        files += 1;
      } catch {
        missing.push(path);
      }
    }
    next = page.next;
  }

  let records = 0;
  for (const [table, rows] of tables) {
    records += rows.length;
    // The BOM makes Excel read accented characters correctly.
    zip.file(`spreadsheets/${table}.csv`, `\uFEFF${toCsv(rows)}`);
    zip.file(`json/${table}.json`, JSON.stringify(rows, null, 2));
  }
  if (missing.length > 0) {
    zip.file('FILES NOT INCLUDED.txt', `These files could not be downloaded:\r\n\r\n${missing.join('\r\n')}\r\n`);
  }
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  return { blob, records, files, missingFiles: missing.length };
}

export function projectRecordsFilename(projectName: string): string {
  const slug = projectName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${slug || 'project'}-records-${new Date().toISOString().slice(0, 10)}.zip`;
}
