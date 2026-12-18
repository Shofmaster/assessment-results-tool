/**
 * Export assessments to the user's local drive as JSON files.
 */

import { downloadBlob } from './downloadBlob';
import { todayIso } from './dates';

export interface AssessmentExportItem {
  data: Record<string, unknown>;
  companyName?: string;
  importedAt?: string;
}

/** Trigger browser download of a single assessment as JSON (re-importable). */
export function downloadAssessmentJson(
  data: Record<string, unknown>,
  options?: { companyName?: string; filename?: string }
): void {
  const companyName = (options?.companyName ?? (data.companyName as string) ?? 'assessment').toString();
  const safeName = companyName.replace(/[^\w\s-]/g, '').replace(/\s+/g, '-');
  const date = todayIso();
  const filename = options?.filename ?? `assessment-${safeName}-${date}.json`;
  const json = JSON.stringify(data, null, 2);
  downloadBlob(new Blob([json], { type: 'application/json' }), filename);
}

/** Trigger browser download of all assessments as a single JSON file. */
export function downloadAssessmentsExport(items: AssessmentExportItem[]): void {
  const date = todayIso();
  const filename = `assessments-export-${date}.json`;
  const payload = items.map(({ data, companyName, importedAt }) => ({
    data,
    companyName: companyName ?? (data.companyName as string),
    importedAt,
  }));
  const json = JSON.stringify(payload, null, 2);
  downloadBlob(new Blob([json], { type: 'application/json' }), filename);
}
