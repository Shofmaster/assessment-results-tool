import { describe, expect, it } from 'vitest';
import { matchDue, withoutRepeats } from '../../../convex/lib/dueMatch';
import {
  compareDue,
  fileProblem,
  newEntries,
  planDue,
  planLogbook,
  readRecordFile,
} from '../../services/recordFiles';
import { rememberColumns } from '../../services/dueListImporter';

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

  it('reads day-first dates, and knows the system by the name of the file', async () => {
    const text = 'Aircraft,Task,Due Date\nN650GA,VOR CHECK,25/12/2026\nN650GA,ELT,03/04/2027\n';
    const f = await readRecordFile(file('traxxall_due.csv', text));
    expect(f).toMatchObject({ provider: 'traxxall', dayFirst: true });
    expect(planDue(f, fleet, '').ready.map((i) => i.nextDueDate)).toEqual(['2026-12-25', '2027-04-03']);
    // Flightdocs is part of Veryon, so its items must not be kept as a second list.
    expect((await readRecordFile(file('Flightdocs due.csv', text))).provider).toBe('veryon');
  });

  it('reads a day-first logbook', async () => {
    const f = await readRecordFile(
      file('log.csv', 'Entry Date,Work Performed\n25/12/2025,Replaced ELT battery\n03/04/2026,VOR check\n')
    );
    expect(f).toMatchObject({ kind: 'logbook', dayFirst: true });
    expect(planLogbook(f, fleet, 'a1').ready.map((e) => e.entryDate)).toEqual(['2025-12-25', '2026-04-03']);
  });

  it('remembers the choices made for a file with the same columns', async () => {
    const text = 'Plane,Job,When\nN650GA,VOR CHECK,03/04/2027\n';
    const first = await readRecordFile(file('a.csv', text));
    expect(fileProblem(first, '')).not.toBeNull();
    rememberColumns(first.headers, {
      provider: 'corridor',
      mapping: { ...first.due, tailNumber: 'Plane', title: 'Job', nextDueDate: 'When' },
      dayFirst: true,
    });
    const next = await readRecordFile(file('b.csv', text));
    expect(next).toMatchObject({ kind: 'due', provider: 'corridor', tailColumn: 'Plane' });
    expect(planDue(next, fleet, '').ready).toMatchObject([{ title: 'VOR CHECK', nextDueDate: '2027-04-03' }]);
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

describe('the same due item from two sources', () => {
  const row = (provider: string, reportAsOfDate: string, more = {}) => ({
    aircraftId: 'a1',
    title: 'Main landing gear strut inspection',
    itemNumber: '32-11-00',
    provider,
    reportAsOfDate,
    ...more,
  });

  it('counts once when they agree, and keeps every limit either gives', () => {
    const rows = [
      row('generic', '2026-12-20', { nextDueHours: 4380.1 }),
      row('camp', '2026-12-10', { nextDueHours: 4380, nextDueDate: '2027-01-05' }),
    ];
    for (const order of [rows, [...rows].reverse()]) {
      expect(withoutRepeats(order)).toEqual([
        expect.objectContaining({ provider: 'generic', nextDueHours: 4380.1, nextDueDate: '2027-01-05' }),
      ]);
    }
  });

  it('goes by the later list when the task has been done since', () => {
    const rows = [
      row('camp', '2026-12-10', { nextDueHours: 4380 }),
      row('generic', '2026-12-20', { nextDueHours: 4980 }),
    ];
    expect(withoutRepeats(rows).map((r) => r.provider)).toEqual(['generic']);
  });

  it('shows both when they disagree and nothing says which is right', () => {
    const sameDay = [
      row('camp', '2026-12-10', { nextDueHours: 4380 }),
      row('generic', '2026-12-10', { nextDueHours: 4980 }),
    ];
    expect(withoutRepeats(sameDay)).toHaveLength(2);
    const unnumbered = sameDay.map((r, i) => ({ ...r, itemNumber: undefined, reportAsOfDate: `2026-12-1${i}` }));
    expect(withoutRepeats(unnumbered)).toHaveLength(2);
  });

  it('leaves other aircraft, other tasks and one list on its own alone', () => {
    const rows = [
      row('camp', '2026-12-10', { nextDueHours: 1 }),
      row('camp', '2026-12-10', { nextDueHours: 1 }),
      row('generic', '2026-12-10', { nextDueHours: 1, itemNumber: '32-21-00' }),
      row('generic', '2026-12-10', { nextDueHours: 1, aircraftId: 'a2' }),
    ];
    expect(withoutRepeats(rows)).toHaveLength(4);
  });
});
