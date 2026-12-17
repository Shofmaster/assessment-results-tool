import { afterEach, describe, expect, it, vi } from 'vitest';
import { MONTH_DAY_YEAR, addMonthsIso, isPastDay, showDate, todayIso } from '../../utils/dates';

afterEach(() => vi.useRealTimers());

describe('plain days', () => {
  it('show as written wherever the shop is', () => {
    for (const value of ['2026-12-10', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00']) {
      expect(showDate(value, MONTH_DAY_YEAR)).toBe('Dec 10, 2026');
    }
    expect(showDate(undefined)).toBe('');
    expect(showDate('soon')).toBe('soon');
  });

  it('today is the local day, late in the evening too', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 17, 23, 30) });
    expect(todayIso()).toBe('2026-12-17');
    expect(isPastDay('2026-12-17')).toBe(false);
    expect(isPastDay('2026-12-16')).toBe(true);
  });

  it('adds months without running into the next one', () => {
    expect(addMonthsIso('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsIso('2025-12-17', 12)).toBe('2026-12-17');
  });
});
