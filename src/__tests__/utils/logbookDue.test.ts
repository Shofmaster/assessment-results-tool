import { describe, expect, it } from 'vitest';
import { recurringWork } from '../../../convex/lib/recurringWork';
import { detailsFromText } from '../../services/logbookEntryParser';
import type { LogbookEntry } from '../../types/logbook';
import { buildDueItems } from '../../utils/logbookDue';

let n = 0;
const entry = (workPerformed: string, rest: Partial<LogbookEntry>) =>
  ({
    _id: `e${(n += 1)}`,
    aircraftId: 'a',
    rawText: workPerformed,
    workPerformed,
    ...rest,
  }) as LogbookEntry;
const due = (entries: LogbookEntry[], hours = 1000) =>
  buildDueItems(entries, [], hours, '2026-12-17').map((i) => [
    i.title,
    i.dueDate ?? i.dueAtHours,
    i.status,
  ]);

describe('what is due, from the logbook', () => {
  it('reads an inspection or check nobody labelled', () => {
    expect(
      due([
        entry('Annual inspection IAW FAR 43 App D', {
          entryType: 'inspection',
          entryDate: '2026-01-05',
        }),
        entry('Transponder check satisfactory', {
          entryType: 'regulatory_check',
          entryDate: '2024-10-01',
        }),
      ])
    ).toEqual([
      ['Annual Inspection', '2027-01-05', 'due_soon'],
      ['91.413 Check', '2026-10-01', 'overdue'],
    ]);
  });

  it('counts only the latest time a job was done', () => {
    const annual = (entryDate: string, nextDueDate?: string) =>
      entry('Annual inspection', {
        entryType: 'inspection',
        inspectionType: 'annual',
        entryDate,
        nextDueDate,
      });
    expect(due([annual('2024-06-01', '2025-06-01'), annual('2026-06-01')])).toEqual([
      ['Annual Inspection', '2027-06-01', 'ok'],
    ]);
  });

  it('lets an annual stand in for a 100-hour, not the other way round', () => {
    const list = due([
      entry('100 hour inspection', {
        entryType: 'inspection',
        entryDate: '2026-02-01',
        totalTimeAtEntry: 800,
      }),
      entry('Annual inspection', {
        entryType: 'inspection',
        entryDate: '2026-08-01',
        totalTimeAtEntry: 950,
      }),
    ]);
    expect(list).toContainEqual(['100-Hour Inspection', 1050, 'due_soon']);
    expect(list).toContainEqual(['Annual Inspection', '2027-08-01', 'ok']);
    expect(list).toHaveLength(2);
  });

  it('keeps a due date on an AD that is not marked recurring, and ignores one that is not a day', () => {
    const ad = {
      adComplianceDetails: [{ adNumber: 'AD 2020-01-02' }],
      adReferences: ['AD 2020-01-02'],
    };
    expect(
      due([
        entry('AD 2020-01-02 c/w', { ...ad, entryDate: '2026-01-01', nextDueDate: '2027-03-01' }),
      ])
    ).toEqual([['AD 2020-01-02 c/w', '2027-03-01', 'ok']]);
    expect(
      due([entry('Greased gear', { entryDate: '2026-01-01', nextDueDate: 'next spring' })])
    ).toEqual([]);
  });

  it('stops an AD that was closed for good, and not one that is only mentioned', () => {
    const ad = (
      entryDate: string,
      complianceMethod?: 'recurring' | 'terminating_action',
      adNumber = 'AD 2020-01-02'
    ) =>
      entry('AD 2020-01-02', {
        entryDate,
        totalTimeAtEntry: 900,
        adReferences: ['AD 2020-01-02'],
        adComplianceDetails: [{ adNumber, complianceMethod }],
        ...(complianceMethod === 'recurring'
          ? { recurrenceInterval: 12, recurrenceUnit: 'calendar_months' as const }
          : {}),
      });
    const repeat = ad('2025-01-01', 'recurring');
    expect(due([repeat, ad('2026-01-01', 'recurring', '2020-01-02')])).toHaveLength(1);
    expect(due([repeat, ad('2026-01-01')])).toEqual([['AD 2020-01-02', undefined, 'unknown']]);
    expect(due([repeat, ad('2026-01-01', 'terminating_action')])).toEqual([]);
    const stated = (list: LogbookEntry[]) => recurringWork(list).filter((w) => w.unit);
    expect(stated([repeat, ad('2026-01-01')])).toHaveLength(1);
    expect(stated([repeat, ad('2026-01-01', 'terminating_action')])).toEqual([]);
  });

  it('counts days as well as months and hours', () => {
    expect(
      due([
        entry('Battery check', {
          entryDate: '2026-12-01',
          recurrenceInterval: 30,
          recurrenceUnit: 'calendar_days',
        }),
      ])
    ).toEqual([['Battery check', '2026-12-31', 'due_soon']]);
  });

  it('works out the same details for an entry typed by hand', () => {
    expect(
      detailsFromText({
        rawText: 'ELT check, recurring every 12 months',
        workPerformed: 'ELT check, recurring every 12 months',
        entryType: 'regulatory_check',
      })
    ).toMatchObject({
      regulatoryBasis: '91.207',
      recurrenceInterval: 12,
      recurrenceUnit: 'calendar_months',
    });
  });
});
