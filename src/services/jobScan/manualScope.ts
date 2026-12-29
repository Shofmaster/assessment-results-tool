/**
 * Picks the manuals Ask may use for one aircraft.
 *
 * Elsewhere in AeroGap a publication with no aircraft link counts as fleet-wide.
 * That is fine for browsing but not for troubleshooting: a manual nobody has
 * labelled would answer for every aircraft. Here, unlinked manuals are used only
 * when their make/model or part number matches, or the mechanic turns them on.
 */
import { modelMatches } from './aircraftIdentity';
import type { ScanAircraft, ScanPublication } from './types';

export interface ManualScope {
  /** Used for answers. */
  manuals: ScanPublication[];
  /** Not labelled for any aircraft; off unless the mechanic opts in. */
  unassigned: ScanPublication[];
}

function normalizePart(raw: string | undefined): string {
  return (raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function scopeManuals(
  publications: ScanPublication[],
  aircraft: ScanAircraft,
  partNumbers: string[] = []
): ManualScope {
  const parts = new Set(partNumbers.map(normalizePart).filter(Boolean));
  const manuals: ScanPublication[] = [];
  const unassigned: ScanPublication[] = [];

  for (const pub of publications) {
    const tails = pub.aircraftIds ?? [];
    const types = pub.aircraftTypeIds ?? [];
    const linkedHere =
      tails.includes(aircraft._id) ||
      (aircraft.aircraftTypeId !== undefined && types.includes(aircraft.aircraftTypeId));
    if (linkedHere) {
      manuals.push(pub);
    } else if (tails.length > 0 || types.length > 0) {
      continue; // Belongs to another aircraft: never offered, even as an opt-in.
    } else if (
      parts.has(normalizePart(pub.partNumber)) ||
      modelMatches(pub.makeModel, aircraft.model)
    ) {
      manuals.push(pub);
    } else if (!pub.makeModel || !aircraft.model) {
      unassigned.push(pub);
    }
    // Remaining case: unlinked but labelled for a different model. Left out.
  }
  return { manuals, unassigned };
}

/**
 * The same rules for a list the server has already cut to this aircraft
 * (`technicalPublications.listByAircraft`), where any link left is a link to it.
 */
export function scopeListedManuals(
  listed: ScanPublication[],
  aircraft: ScanAircraft,
  partNumbers: string[] = []
): ManualScope {
  const linked = (p: ScanPublication) => Boolean(p.aircraftIds?.length || p.aircraftTypeIds?.length);
  const { manuals, unassigned } = scopeManuals(
    listed.filter((p) => !linked(p)),
    aircraft,
    partNumbers
  );
  return { manuals: [...listed.filter(linked), ...manuals], unassigned };
}

/** "Citation AMM (Rev 42, 2026-03-01)", or says plainly that no revision is on file. */
export function manualLabel(pub: ScanPublication): string {
  const rev = [pub.revisionNumber ? `Rev ${pub.revisionNumber}` : '', pub.revisionDate ?? '']
    .filter(Boolean)
    .join(', ');
  return `${pub.title} (${rev || 'revision not recorded'})`;
}
