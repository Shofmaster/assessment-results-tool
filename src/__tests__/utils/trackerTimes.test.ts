import { describe, expect, it } from 'vitest';
import { forecastProject } from '../../utils/dueForecast';
import type { ExternalDueRow } from '../../utils/dueListReconcile';
import { compareTimes, impliedHours } from '../../utils/trackerTimes';

const row = (over: Partial<ExternalDueRow>): ExternalDueRow => ({
  sourceId: 'x',
  aircraftId: 'a1',
  provider: 'camp',
  title: 'LUBE',
  ...over,
});
/** Items due at these hours, worked out from an aircraft at `total`. */
const from = (total: number, ...due: number[]) =>
  due.map((d) => row({ nextDueHours: d, remainingText: `${(d - total).toFixed(1)} HRS` }));
const plane = {
  aircraftId: 'a1',
  tailNumber: 'N650GA',
  currentTotalTime: 4522.2,
  currentAsOfDate: '2026-12-17T10:00:00Z',
  fromAvianis: true,
};

describe('the hours a tracker worked from', () => {
  it('comes from due and remaining, overdue items included', () => {
    expect(impliedHours(from(4522.2, 4642, 4500, 5000))).toBeCloseTo(4522.2);
  });
  it('is not guessed from one item, a column of tolerances, or days', () => {
    expect(impliedHours(from(4522.2, 4642))).toBeUndefined();
    const tolerance = [4642, 4700, 5000].map((d) =>
      row({ nextDueHours: d, remainingText: '10 hrs' })
    );
    expect(impliedHours(tolerance)).toBeUndefined();
    expect(
      impliedHours([4642, 4642].map((d) => row({ nextDueHours: d, remainingText: '30 days' })))
    ).toBeUndefined();
  });
});

describe('comparing hours', () => {
  it('says nothing when they match', () => {
    expect(compareTimes([plane], from(4522.6, 4642, 4700))).toEqual([]);
  });
  it('names both figures when they do not', () => {
    const [m] = compareTimes([plane], from(4560, 4642, 4700));
    expect(m).toMatchObject({ tailNumber: 'N650GA', provider: 'camp' });
    expect(m.note).toBe('CAMP worked from 4,560.0 hr; Avianis has 4,522.2 hr.');
  });
  it('lets an older report show fewer hours, but not more', () => {
    const dated = (rows: ExternalDueRow[]) =>
      rows.map((r) => ({ ...r, reportAsOfDate: '2026-12-01' }));
    expect(compareTimes([plane], dated(from(4500, 4642, 4700)))).toEqual([]);
    expect(compareTimes([plane], dated(from(4560, 4642, 4700)))).toHaveLength(1);
    expect(compareTimes([plane], from(4500, 4642, 4700))).toHaveLength(1);
  });
  it('catches work done at hours the aircraft has not reached', () => {
    const [m] = compareTimes([{ ...plane, fromAvianis: false }], [row({ lastDoneHours: 4600 })]);
    expect(m.note).toBe('CAMP shows work done at 4,600.0 hr; AeroGap has 4,522.2 hr.');
  });
  it('keeps trackers and aircraft apart, and skips aircraft with no hours', () => {
    const rows = [
      ...from(4522, 4642, 4700),
      ...from(4600, 4642, 4700).map((r) => ({ ...r, provider: 'veryon' })),
    ];
    expect(compareTimes([plane], rows).map((m) => m.provider)).toEqual(['veryon']);
    expect(compareTimes([{ ...plane, currentTotalTime: undefined }], rows)).toEqual([]);
  });
});

describe('deferral deadlines', () => {
  const due = (expiresAt?: string) =>
    forecastProject(
      [{ aircraftId: 'a1', tailNumber: 'N650GA' }],
      [
        {
          kind: 'deferral',
          sourceId: 'd1',
          aircraftId: 'a1',
          title: 'Deferral: ADF INOP',
          expiresAt,
        },
      ],
      new Date(2026, 11, 17)
    ).items[0];
  it('are due on the day the deferral runs out', () => {
    expect(due('2026-12-20T00:00:00Z')).toMatchObject({
      days: 3,
      bucket: 'due30',
      tailNumber: 'N650GA',
      stale: false,
    });
    expect(due('2026-12-10').bucket).toBe('overdue');
  });
  it('are kept in sight when no date was given', () => {
    expect(due()).toMatchObject({
      bucket: 'unforecastable',
      reasons: ['no expiry date on the deferral'],
    });
  });
});
