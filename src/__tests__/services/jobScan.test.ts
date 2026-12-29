import { describe, expect, it } from 'vitest';
import {
  identifyAircraft,
  modelMatches,
  normalizeSerial,
  normalizeTail,
} from '../../services/jobScan/aircraftIdentity';
import { manualLabel, scopeListedManuals, scopeManuals } from '../../services/jobScan/manualScope';
import { FrameGate, MAX_UNATTENDED_READS, MIN_READ_INTERVAL_MS } from '../../services/jobScan/frameGate';
import {
  addReading,
  coerceReading,
  describeFacts,
  EMPTY_FACTS,
  parseReading,
} from '../../services/jobScan/screenReader';
import type { ScanAircraft, ScanPublication } from '../../services/jobScan/types';

const g650: ScanAircraft = { _id: 'a1', tailNumber: 'N650GA', model: 'G650', serial: '6123', aircraftTypeId: 't650' };
const cj: ScanAircraft = { _id: 'a2', tailNumber: 'N120CJ', model: '525B', serial: '525B-0123' };
const fleet = [g650, cj];
const see = (tailNumber = '', aircraftSerial = '') => ({ tailNumber, aircraftSerial });

describe('identifyAircraft', () => {
  it('is certain only when tail and serial agree', () => {
    expect(identifyAircraft(see('N650GA', 'S/N 6123'), fleet)).toEqual({ status: 'certain', aircraft: g650 });
  });

  it('asks for confirmation on a tail or a serial alone', () => {
    expect(identifyAircraft(see('n-650ga'), fleet)).toMatchObject({ status: 'confirm', matchedBy: 'tail' });
    expect(identifyAircraft(see('', '6123'), fleet)).toMatchObject({ status: 'confirm', matchedBy: 'serial' });
  });

  it('reports a conflict when the serial belongs to something else', () => {
    const r = identifyAircraft(see('N650GA', '525B-0123'), fleet);
    expect(r).toMatchObject({ status: 'conflict', candidates: [g650, cj] });
  });

  it('flags a re-registered aircraft instead of adding it twice', () => {
    expect(identifyAircraft(see('N999ZZ', '6123'), fleet)).toMatchObject({ status: 'conflict', candidates: [g650] });
  });

  it('never matches a near miss', () => {
    expect(identifyAircraft(see('N651GA'), fleet)).toEqual({ status: 'unknown', tailNumber: 'N651GA' });
    expect(identifyAircraft(see('', '612'), fleet)).toEqual({ status: 'none' });
  });

  it('offers every aircraft sharing a serial', () => {
    const twin = { _id: 'a3', tailNumber: 'N1AB', serial: '6123' };
    expect(identifyAircraft(see('', '6123'), [...fleet, twin])).toMatchObject({ candidates: [g650, twin] });
  });
});

describe('normalizing identifiers', () => {
  it('reads O and I as digits only in US tails', () => {
    expect(normalizeTail('N12OCJ')).toBe('N120CJ');
    expect(normalizeTail('C-GOIL')).toBe('CGOIL');
  });

  it('keeps leading zeros and serials that start with SN', () => {
    expect(normalizeSerial('Serial No. 0123')).toBe('0123');
    expect(normalizeSerial('SN1234')).toBe('SN1234');
  });
});

describe('modelMatches', () => {
  it('does not confuse variants', () => {
    expect(modelMatches('Cessna 525B CJ3', '525B')).toBe(true);
    expect(modelMatches('Cessna 525B CJ3', '525')).toBe(false);
    expect(modelMatches('Gulfstream G650', 'G650ER')).toBe(false);
    expect(modelMatches('Gulfstream', undefined)).toBe(false);
  });

  it('knows the ways a GV is written, and that a GV-SP is a different aircraft', () => {
    const written = ['GV', 'G-V', 'Gulfstream V', 'Gulfstream GV', 'Gulfstream Aerospace G-V'];
    for (const manual of written)
      for (const model of written) expect(modelMatches(manual, model), `${manual} / ${model}`).toBe(true);
    for (const other of ['GV-SP (G550)', 'G-V-SP', 'GV SP', 'G550', 'GIV', 'G-IV', 'GVI', 'Gulfstream']) {
      expect(modelMatches(other, 'GV'), other).toBe(false);
      expect(modelMatches('Gulfstream GV', other), other).toBe(false);
    }
    expect(modelMatches('GV-SP (G550)', 'G550')).toBe(true);
    expect(modelMatches('G-V / GV-SP', 'GV')).toBe(true);
  });
});

describe('scopeManuals', () => {
  const pub = (documentId: string, extra: Partial<ScanPublication> = {}): ScanPublication => ({
    documentId,
    title: documentId,
    ...extra,
  });
  const ids = (pubs: ScanPublication[]) => pubs.map((p) => p.documentId);

  it('uses linked and model-matched manuals, and never another aircraft\'s', () => {
    const scope = scopeManuals(
      [
        pub('tail', { aircraftIds: ['a1'] }),
        pub('type', { aircraftTypeIds: ['t650'] }),
        pub('model', { makeModel: 'Gulfstream G650' }),
        pub('other-tail', { aircraftIds: ['a2'], makeModel: 'G650' }),
        pub('other-model', { makeModel: 'Cessna 525B' }),
        pub('blank'),
      ],
      g650,
    );
    expect(ids(scope.manuals)).toEqual(['tail', 'type', 'model']);
    expect(ids(scope.unassigned)).toEqual(['blank']);
  });

  it('keeps every linked manual from a list already cut to the aircraft', () => {
    const gv: ScanAircraft = { _id: 'v', tailNumber: 'N1GV', model: 'GV' }; // type id not known
    const scope = scopeListedManuals(
      [
        pub('type', { aircraftTypeIds: ['tgv'] }),
        pub('tail', { aircraftIds: ['v'] }),
        pub('model', { makeModel: 'Gulfstream G-V' }),
        pub('g550', { makeModel: 'GV-SP (G550)' }),
        pub('blank'),
      ],
      gv,
    );
    expect(ids(scope.manuals)).toEqual(['type', 'tail', 'model']);
    expect(ids(scope.unassigned)).toEqual(['blank']);
  });

  it('brings in a component manual when its part number is in view', () => {
    const cmm = pub('cmm', { partNumber: '114-5000-1' });
    expect(ids(scopeManuals([cmm], g650, ['1145000-1']).manuals)).toEqual(['cmm']);
    expect(ids(scopeManuals([cmm], g650).manuals)).toEqual([]);
  });

  it('does not treat missing part numbers as a match', () => {
    expect(ids(scopeManuals([pub('blank')], g650, ['']).manuals)).toEqual([]);
  });

  it('says when no revision is on file', () => {
    expect(manualLabel(pub('AMM', { revisionNumber: '42' }))).toBe('AMM (Rev 42)');
    expect(manualLabel(pub('AMM'))).toBe('AMM (revision not recorded)');
  });
});

describe('FrameGate', () => {
  const frame = (seed: number) => Float32Array.from({ length: 768 }, (_, i) => ((i * 37 + seed * 91) % 255));
  const blank = new Float32Array(768).fill(120);
  const hold = (gate: FrameGate, f: Float32Array, at: number) => [0, 1, 2, 3].map((n) => gate.offer(f, at + n)).filter(Boolean).length;

  it('reads a steady view once, then waits for a different one', () => {
    const gate = new FrameGate();
    expect(hold(gate, frame(1), 0)).toBe(1);
    expect(hold(gate, frame(1), MIN_READ_INTERVAL_MS * 2)).toBe(0);
    expect(hold(gate, frame(2), MIN_READ_INTERVAL_MS * 3)).toBe(1);
  });

  it('ignores blank and moving views and respects the interval', () => {
    const gate = new FrameGate();
    expect(hold(gate, blank, 0)).toBe(0);
    expect([1, 2, 3, 4].some((s) => gate.offer(frame(s), s))).toBe(false);
    expect(hold(gate, frame(5), 10)).toBe(1);
    expect(hold(gate, frame(6), 20)).toBe(0);
  });

  it('reads a short tail number on a plain surface', () => {
    const tail = new Float32Array(768).fill(225);
    for (let i = 130; i < 138; i++) tail[i] = 120;
    expect(hold(new FrameGate(), tail, 0)).toBe(1);
  });

  it('reads the next white page after moving to it, but not hand shake', () => {
    const page = (offset: number) =>
      Float32Array.from({ length: 768 }, (_, i) => ((i + offset) % 40 === 0 ? 150 : 235));
    const gate = new FrameGate();
    expect(hold(gate, page(0), 0)).toBe(1);
    expect(hold(gate, page(3), MIN_READ_INTERVAL_MS * 2)).toBe(0);
    gate.offer(new Float32Array(768).fill(40), MIN_READ_INTERVAL_MS * 3);
    expect(hold(gate, page(3), MIN_READ_INTERVAL_MS * 4)).toBe(1);
  });

  it('stops after enough unattended reads until touched', () => {
    const gate = new FrameGate();
    let reads = 0;
    for (let i = 0; i < MAX_UNATTENDED_READS + 5; i++) reads += hold(gate, frame(i % 2), i * MIN_READ_INTERVAL_MS * 2);
    expect(reads).toBe(MAX_UNATTENDED_READS);
    gate.attend();
    expect(hold(gate, frame(7), 1e9)).toBe(1);
  });
});

describe('readings', () => {
  it('accepts bare or fenced JSON and rejects prose', () => {
    expect(parseReading('{"useful":true,"tailNumber":"N1"}')?.tailNumber).toBe('N1');
    expect(parseReading('```json\n{"useful":true}\n```')?.useful).toBe(true);
    expect(parseReading('I cannot read this')).toBeNull();
  });

  it('accumulates identifiers and ignores useless frames', () => {
    const first = addReading(EMPTY_FACTS, coerceReading({ useful: true, problem: 'Hyd leak', partNumbers: ['A'] }));
    const second = addReading(first, coerceReading({ useful: true, partNumbers: ['B', 'A', 7] }));
    expect(second.partNumbers).toEqual(['B', 'A']);
    expect(second.problem).toBe('Hyd leak');
    expect(addReading(second, coerceReading({ useful: false, problem: 'x' }))).toBe(second);
    expect(describeFacts(second)).toBe('Reported problem: Hyd leak\nPart numbers: B, A');
    expect(describeFacts(EMPTY_FACTS)).toBe('');
  });
});
