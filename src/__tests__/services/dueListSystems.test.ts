import { afterEach, describe, expect, it } from 'vitest';
import { normaliseDate, parseCSV } from '../../services/csvImporter';
import {
  autoDetectDueListMapping,
  buildDueListPreview,
  detectDateOrder,
  detectDueListProvider,
  dueListMappingIssues,
  dueListProviderLabel,
  rememberColumns,
  rememberedColumns,
} from '../../services/dueListImporter';

const load = (text: string) => {
  const { headers, rows } = parseCSV(text);
  const mapping = autoDetectDueListMapping(headers, detectDueListProvider(headers));
  return {
    issues: dueListMappingIssues(mapping),
    preview: buildDueListPreview(rows, headers, mapping),
  };
};

describe('due lists exported from different systems', () => {
  it('reads a spreadsheet copy with a byte-order mark, quotes and commas', () => {
    const { issues, preview } = load(
      '﻿Tail Number,Description,ATA,Due Date,Due Hours\r\nN-650GA,"FUEL LEAK CHECK, LEFT",28,01/15/2027,"4,642.0"\r\n'
    );
    expect(issues).toEqual([]);
    expect(preview[0].mapped).toMatchObject({
      tailNumber: 'N650GA',
      title: 'FUEL LEAK CHECK, LEFT',
      nextDueDate: '2027-01-15',
      nextDueHours: 4642,
    });
  });

  it('reads tab and semicolon separated lists', () => {
    for (const s of ['\t', ';']) {
      const { preview } = load(
        ['Tail', 'Task', 'Due Date'].join(s) + '\n' + ['N1AB', 'VOR CHECK', '15-Dec-2026'].join(s)
      );
      expect(preview[0].mapped).toMatchObject({ tailNumber: 'N1AB', nextDueDate: '2026-12-15' });
    }
  });

  it('reads hours and landings that carry a unit', () => {
    const { preview } = load(
      'Tail,Task,Due Hours,Due Landings\nN1AB,LUBE,"4,642.0 HRS",1800 AFL\nN1AB,WASH,N/A,\n'
    );
    expect(preview[0].mapped).toMatchObject({ nextDueHours: 4642, nextDueCycles: 1800 });
    expect(preview[1].mapped?.nextDueHours).toBeUndefined();
  });
});

describe('dates', () => {
  it.each([
    ['12/15/2026', '2026-12-15'],
    ['15-Dec-26', '2026-12-15'],
    ['December 15, 2026', '2026-12-15'],
    ['2026-12-15', '2026-12-15'],
    ['15 Dec 2026', '2026-12-15'],
    ['2026-12-15T00:00:00', '2026-12-15'],
    ['12/15/2026 12:00:00 AM', '2026-12-15'],
  ])('reads %s', (raw, iso) => expect(normaliseDate(raw)).toBe(iso));

  it.each(['15/13/2026', '02/30/2026', '2026-13-01', '00/10/2026', '31-Feb-2026'])(
    'does not turn %s into a date that does not exist',
    (raw) => expect(normaliseDate(raw)).toBeNull()
  );

  it('reads day-first dates when the file is day first, and dotted ones always', () => {
    expect(normaliseDate('25/12/2026', true)).toBe('2026-12-25');
    expect(normaliseDate('03-04-2026', true)).toBe('2026-04-03');
    expect(normaliseDate('25.12.2026')).toBe('2026-12-25');
    expect(normaliseDate('12/25/2026', true)).toBeNull();
  });

  it('refuses a day-first date, so the person is warned about the file', () => {
    expect(normaliseDate('25/12/2026')).toBeNull();
  });
});

describe('which way round a file writes its dates', () => {
  const order = (...dates: string[]) => {
    const { headers, rows } = parseCSV(`Tail,Task,Due Date\n${dates.map((d) => `N1AB,LUBE,${d}`).join('\n')}\n`);
    return detectDateOrder(rows, headers, autoDetectDueListMapping(headers));
  };
  it('lets one clear date settle the whole file', () => {
    expect(order('03/04/2026', '25/12/2026')).toEqual({ dayFirst: true, unclear: false });
    expect(order('03/04/2026', '12/25/2026')).toEqual({ dayFirst: false, unclear: false });
  });
  it('says so when nothing settles it, or the file contradicts itself', () => {
    expect(order('03/04/2026', '05/06/2026').unclear).toBe(true);
    expect(order('03/04/2026', '25/12/2026', '12/25/2026')).toEqual({ dayFirst: false, unclear: true });
  });
  it('does not ask when there is nothing to ask about', () => {
    expect(order('2026-12-25', '05/05/2026').unclear).toBe(false);
  });
});

describe('other trackers', () => {
  afterEach(() => localStorage.clear());

  it('finds columns with decorated headings', () => {
    const { issues, preview } = load(
      'Reg. No.,Task Title,Next Due (Hrs),Next Due (Ldg),Calendar Due,Hours Remaining\nG-ABCD,LUBE,4642:30,1800,25.12.2026,119.8\n'
    );
    expect(issues).toEqual([]);
    expect(preview[0].mapped).toMatchObject({
      tailNumber: 'GABCD',
      nextDueHours: 4642.5,
      nextDueCycles: 1800,
      nextDueDate: '2026-12-25',
      remainingText: '119.8 hours',
    });
  });

  it('knows a tracker by the name of its file, not by a word that only looks like it', () => {
    expect(detectDueListProvider(['a'], 'Traxxall_due-list.csv')).toBe('traxxall');
    expect(detectDueListProvider(['a'], 'campaign.csv')).toBe('generic');
    expect(dueListProviderLabel('corridor')).toBe('CORRIDOR');
  });

  it('remembers the columns picked for a file with the same headings', () => {
    const headers = ['Ship', 'Job', 'When'];
    const mapping = { ...autoDetectDueListMapping(headers), tailNumber: 'Ship', title: 'Job', nextDueDate: 'When' };
    expect(rememberedColumns(headers)).toBeNull();
    rememberColumns(headers, { provider: 'traxxall', mapping, dayFirst: true });
    expect(rememberedColumns(headers)).toEqual({ provider: 'traxxall', mapping, dayFirst: true });
    expect(rememberedColumns(['Ship', 'Job'])).toBeNull();
  });
});
