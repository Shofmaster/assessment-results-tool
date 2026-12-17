import { describe, expect, it } from 'vitest';
import { matchDue } from '../../../convex/lib/dueMatch';
import {
  compareDue,
  fileProblem,
  newEntries,
  planDue,
  planLogbook,
  readRecordFile,
} from '../../services/recordFiles';

const fleet = [
  { _id: 'a1', tailNumber: 'N650GA' },
  { _id: 'a2', tailNumber: 'N-123AB' },
];
const file = (name: string, text: string, day = '2026-12-10T12:00:00') =>
  new File([text], name, { lastModified: new Date(day).getTime() });

describe('reading an export', () => {
  it('finds the headings under a report title and groups by aircraft', async () => {
    const f = await readRecordFile(
      file(
        'due.csv',
        '\ufeffCAMP Maintenance Due List,,\nPrinted 12/10/2026,,\nTail Number,Description,Next Due Date\n' +
          'N123AB,ELT BATTERY,1/5/27\nN650GA,VOR CHECK,2026-12-30 00:00:00\nN999XX,CVR,1/1/2027\nN650GA,,1/1/2027\n'
      )
    );
    expect(f).toMatchObject({ kind: 'due', provider: 'camp', asOf: '2026-12-10', tailColumn: 'Tail Number' });
    expect(fileProblem(f, '')).toBeNull();
    const plan = planDue(f, fleet, '');
    expect(plan.ready).toMatchObject([
      { aircraftId: 'a2', title: 'ELT BATTERY', nextDueDate: '2027-01-05' },
      { aircraftId: 'a1', title: 'VOR CHECK', nextDueDate: '2026-12-30' },
    ]);
    expect(plan).toMatchObject({ unknownTails: ['N999XX'], skipped: 1 });
  });

  it('asks for the aircraft when a logbook file does not name one', async () => {
    const f = await readRecordFile(
      file('log.csv', 'Entry Date,Work Performed,Total Time\n1/2/2026,Replaced ELT battery,4500.1\n')
    );
    expect(f.kind).toBe('logbook');
    expect(fileProblem(f, '')).toContain('aircraft');
    const { ready } = planLogbook(f, fleet, 'a1');
    expect(ready).toMatchObject([{ aircraftId: 'a1', entryDate: '2026-01-02' }]);
    expect(newEntries([], [...ready, ...ready])).toHaveLength(1);
    expect(newEntries(ready, ready)).toHaveLength(0);
  });

  it('says what to do with a file it cannot read', async () => {
    await expect(readRecordFile(file('old.xls', 'x'))).rejects.toThrow('.xlsx');
    await expect(readRecordFile(file('scan.pdf', 'x'))).rejects.toThrow('.csv');
    await expect(readRecordFile(file('empty.csv', 'Description\n'))).rejects.toThrow('No rows');
  });
});

describe('matching due items', () => {
  it('pairs a full task number with its chapter, but never two different numbers', () => {
    expect(
      matchDue(
        [{ title: 'VOR Check', ataChapter: '34' }, { title: 'PUMP', itemNumber: '282651' }],
        [{ title: 'VOR CHECK', itemNumber: '345004' }, { title: 'PUMP', itemNumber: '282653' }]
      )
    ).toEqual([0, -1]);
  });

  it('does not guess between two that could both be it', () => {
    const pumps = [
      { title: 'PUMP', itemNumber: '282651' },
      { title: 'PUMP', itemNumber: '282653' },
    ];
    expect(matchDue(pumps, [{ title: 'PUMP' }])).toEqual([-1]);
    expect(matchDue(pumps, [...pumps].reverse())).toEqual([1, 0]);
  });

  it('counts what a save would change, for the aircraft in the file only', () => {
    const at = { provider: 'camp', createdAt: '', reportAsOfDate: '2026-12-01' };
    const stored = [
      { ...at, _id: '1', aircraftId: 'a1', title: 'A', nextDueHours: 100 },
      { ...at, _id: '2', aircraftId: 'a1', title: 'B', nextDueHours: 100 },
      { ...at, _id: '3', aircraftId: 'a1', title: 'C', nextDueHours: 100 },
      { ...at, _id: '4', aircraftId: 'a1', title: 'D', reportAsOfDate: '2026-12-12' },
      { ...at, _id: '5', aircraftId: 'a2', title: 'E' },
    ];
    const items = [
      { aircraftId: 'a1', title: 'A', nextDueHours: 100.1 },
      { aircraftId: 'a1', title: 'B', nextDueHours: 200 },
      { aircraftId: 'a1', title: 'D' },
      { aircraftId: 'a1', title: 'F' },
    ];
    expect(compareDue(stored, items, 'camp', '2026-12-10')).toEqual({
      added: 1,
      changed: 1,
      same: 1,
      missing: 1,
      newer: 1,
    });
  });
});
