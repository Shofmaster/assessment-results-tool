import { describe, expect, it } from 'vitest';
import { pageProvider, parseTimes, readDueRows } from '../../services/cmp/pageRecords';

const today = new Date(2026, 11, 17);
const row = (cells: Record<string, string>, list = 'Due List') => ({
  list,
  cells: Object.entries(cells).map(([head, text]) => ({ head, text })),
});
const due = (number: string, title: string, left: string, list?: string) =>
  row({ 'ATA Code': number, Description: title, Remains: left }, list);
const times = { hours: 4522.2, landings: 1681, asOf: '2026-12-17' };

describe('reading times off the page', () => {
  it('takes totals and the log date, and ignores the Hobbs meter', () => {
    expect(
      parseTimes(
        ['Total Time: 4,522.2 HRS', 'Landings: 1681 AFL', 'Hobbs: 12.0', 'Log Date: 12/15/2026'],
        '2026-12-17'
      )
    ).toEqual({ hours: 4522.2, landings: 1681, asOf: '2026-12-15' });
  });

  it('does not take hours and minutes for a decimal', () => {
    expect(parseTimes(['Total Time: 4522:12'], '2026-12-17')).toEqual({ asOf: '2026-12-17' });
  });
});

describe('reading a due list off the page', () => {
  const read = (...rows: ReturnType<typeof row>[]) => readDueRows(rows, 'N650GA', times, today);

  it('works out when each item is due from what is left, ignoring the tolerance', () => {
    const items = read(
      due('282653 (P)', 'FUEL LEAK CHECK', '119.8 HRS (+50 HRS)'),
      due('345004', 'VOR CHECK', '-87d'),
      due('320001', 'TIRE CHECK', '45 AFL'),
      due('256000', 'ELT BATTERY', '3 MOS')
    );
    expect(items).toMatchObject([
      { title: 'FUEL LEAK CHECK', itemNumber: '282653', ataChapter: '28', nextDueHours: 4642 },
      { title: 'VOR CHECK', nextDueDate: '2026-09-21' },
      { title: 'TIRE CHECK', nextDueLandings: 1726 },
      { title: 'ELT BATTERY', remainingText: '3 MOS' },
    ]);
    expect(items[0].nextDueDate).toBeUndefined();
    expect(items[3].nextDueDate).toBeUndefined();
  });

  it('leaves out squawk lists, other aircraft, repeats and rows with nothing due', () => {
    expect(
      read(
        due('1', 'SEAT TORN', '3d', 'Discrepancies'),
        row({ 'Tail Number': 'N999XX', Description: 'VOR CHECK', Remains: '3d' }),
        due('345004', 'CVR', '3d'),
        due('345004', 'CVR', '3d'),
        due('2', 'NOTE', 'see card')
      ).map((i) => i.title)
    ).toEqual(['CVR']);
  });

  it('gives no hours when the page does not show the total', () => {
    const [item] = readDueRows([due('1', 'A', '10 HRS')], 'N1', { asOf: '2026-12-17' }, today);
    expect(item.nextDueHours).toBeUndefined();
    expect(item.remainingText).toBe('10 HRS');
  });
});

it('knows CAMP by its own address only', () => {
  expect(pageProvider('www.mygulfstream.com')).toBe('camp');
  expect(pageProvider('mygulfstream.com.example.net')).toBe('generic');
});
