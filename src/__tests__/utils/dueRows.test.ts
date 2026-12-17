import { describe, expect, it } from 'vitest';
import { dueOverview } from '../../utils/dueRows';
import { ageText, isOld } from '../../utils/recordAge';

const today = new Date(2026, 11, 17);
const item = (sourceId: string, more: object) => ({
  sourceId,
  aircraftId: 'a1',
  provider: 'camp',
  title: sourceId,
  ...more,
});

it('puts tracker items in time by whichever limit comes first, and loses none', () => {
  const { rows, undated } = dueOverview(
    {
      // No earlier reading, so there is no daily rate.
      aircraft: [{ aircraftId: 'a1', tailNumber: 'N1', currentTotalTime: 1000, currentAsOfDate: '2026-12-17' }],
      scheduleItems: [],
      recurringEntries: [],
      components: [],
      externalItems: [
        item('later', { nextDueDate: '2027-01-16' }),
        item('past its hours', { nextDueDate: '2027-01-16', nextDueHours: 990 }),
        item('hours only', { nextDueHours: 1100 }),
      ],
    },
    today
  );
  expect(rows.map((r) => [r.title, r.bucket, r.dueText])).toEqual([
    ['past its hours', 'overdue', 'overdue by 10 hr'],
    ['later', 'due30', 'due in 30 days'],
  ]);
  expect(undated.map((i) => [i.title, i.leftText])).toEqual([['hours only', '100 hr left']]);
});

it('says how old a record is', () => {
  expect(ageText('2026-12-17', today)).toBe('today');
  expect(ageText('2026-12-05', today)).toBe('12 days ago');
  expect(isOld('2026-12-10', today)).toBe(false);
  expect(isOld('2026-12-09', today)).toBe(true);
  expect(isOld(null, today)).toBe(false);
});

describe('deferrals', () => {
  it('are listed by the day they run out, and never as missing from a tracker', () => {
    const { rows, reconcile } = dueOverview(
      {
        aircraft: [{ aircraftId: 'a1', tailNumber: 'N650GA' }],
        scheduleItems: [],
        recurringEntries: [],
        components: [],
        deferrals: [{ kind: 'deferral', sourceId: 'd1', aircraftId: 'a1', title: 'Deferral: ADF', expiresAt: '2026-12-20' }],
        externalItems: [{ sourceId: 'x', aircraftId: 'a1', provider: 'camp', title: 'VOR CHECK', nextDueDate: '2027-01-05' }],
      },
      new Date(2026, 11, 17)
    );
    expect(rows.map((r) => [r.source, r.days])).toEqual([['deferral', 3], ['tracker', 19]]);
    expect(reconcile?.pairs.map((p) => p.status)).toEqual(['only_external']);
  });
});
