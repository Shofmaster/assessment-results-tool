/**
 * Decides which aircraft the mechanic is standing at, from what the camera read.
 *
 * The wrong aircraft means the wrong manual, so this never guesses: only exact
 * matches count, near misses are reported as unknown, and anything short of
 * tail AND serial agreeing asks the mechanic to confirm.
 */
import type { ScanAircraft, ScreenReading } from './types';

export type IdentityResult =
  /** Nothing identifying was in view. */
  | { status: 'none' }
  /** Tail and serial both match the same aircraft: safe to select. */
  | { status: 'certain'; aircraft: ScanAircraft }
  /** One identifier matched: ask for one tap. */
  | { status: 'confirm'; candidates: ScanAircraft[]; matchedBy: 'tail' | 'serial' }
  /** Tail and serial disagree. */
  | { status: 'conflict'; candidates: ScanAircraft[]; reason: string }
  /** A tail was read that is not in this project. */
  | { status: 'unknown'; tailNumber: string };

/**
 * US registrations never contain the letters I or O, so a camera reading of
 * "N12O" can only be N120. Other countries do use them; leave those alone.
 */
export function normalizeTail(raw: string | undefined): string {
  const compact = (raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^N[0-9OI]/.test(compact) && compact.length <= 6) {
    return `N${compact.slice(1).replace(/O/g, '0').replace(/I/g, '1')}`;
  }
  return compact;
}

/** Leading zeros are kept: "0123" and "123" can be different airframes. */
export function normalizeSerial(raw: string | undefined): string {
  return (raw ?? '')
    .toUpperCase()
    .replace(/^\s*(S\/N|SN\b|SERIAL(\s+(NO|NUMBER))?)[\s.:#]*/, '')
    .replace(/[^A-Z0-9]/g, '');
}

export function identifyAircraft(
  reading: Pick<ScreenReading, 'tailNumber' | 'aircraftSerial'>,
  fleet: ScanAircraft[]
): IdentityResult {
  const tail = normalizeTail(reading.tailNumber);
  const serial = normalizeSerial(reading.aircraftSerial);
  const byTail = tail ? fleet.filter((a) => normalizeTail(a.tailNumber) === tail) : [];
  const bySerial = serial ? fleet.filter((a) => normalizeSerial(a.serial) === serial) : [];

  if (byTail.length > 1) return { status: 'confirm', candidates: byTail, matchedBy: 'tail' };

  if (byTail.length === 1) {
    const aircraft = byTail[0];
    const onFile = normalizeSerial(aircraft.serial);
    if (serial && onFile && serial !== onFile) {
      return {
        status: 'conflict',
        candidates: [aircraft, ...bySerial],
        reason: `The camera read ${aircraft.tailNumber} with serial ${reading.aircraftSerial.trim()}, but ${aircraft.tailNumber} is on file as serial ${aircraft.serial}.`,
      };
    }
    if (serial && onFile) return { status: 'certain', aircraft };
    return { status: 'confirm', candidates: byTail, matchedBy: 'tail' };
  }

  if (tail) {
    // A re-registered aircraft shows up here: new tail, serial already on file.
    if (bySerial.length > 0) {
      return {
        status: 'conflict',
        candidates: bySerial,
        reason: `${tail} is not in this project, but serial ${reading.aircraftSerial.trim()} is on file under ${bySerial.map((a) => a.tailNumber).join(', ')}.`,
      };
    }
    return { status: 'unknown', tailNumber: tail };
  }

  // Serials repeat across manufacturers, so a serial alone always needs a tap.
  if (bySerial.length > 0) return { status: 'confirm', candidates: bySerial, matchedBy: 'serial' };
  return { status: 'none' };
}

/**
 * Gulfstreams with Roman numerals are written many ways: GV, G-V and Gulfstream V are
 * one aircraft. GV-SP (G550) and GIV-X (G450) are others, so the suffix stays attached.
 */
const GULFSTREAM =
  /\b(?:GULFSTREAM\s+(?:G[\s\-–]?)?|G[\s\-–]?)(VIII|VII|VI|IV|V|III|II)(?:[\s\-–]?(SP|X|B|ER))?\b/g;

function modelTokens(value: string | undefined): string[] {
  const text = (value ?? '')
    .toUpperCase()
    .replace(GULFSTREAM, (_, numeral: string, suffix = '') => ` G${numeral}${suffix} `);
  const tokens = text.match(/[A-Z0-9]+/g) ?? [];
  // The maker's name says nothing about which model it is.
  const model = tokens.filter((t) => t !== 'GULFSTREAM' && t !== 'AEROSPACE');
  return model.length ? model : tokens;
}

/**
 * Whole-token match, so "525" does not match "525B" and "G650" does not match
 * "G650ER". Those are different aircraft with different data.
 */
export function modelMatches(text: string | undefined, model: string | undefined): boolean {
  const wanted = modelTokens(model);
  if (wanted.length === 0) return false;
  const have = new Set(modelTokens(text));
  return wanted.every((t) => have.has(t));
}
