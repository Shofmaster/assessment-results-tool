import { addMonthsClamped, formatDateOnly, parseDateOnly } from './dueForecast';

/**
 * Plain days such as "2026-12-17". `new Date("2026-12-17")` is midnight in
 * London, which is still the 16th in the US, so these never go through it.
 */

/** Today where the person is, not in London. */
export const todayIso = (): string => formatDateOnly(new Date());

/** A plain day, or a timestamp at midnight, which is how some systems send one. */
const PLAIN_DAY = /^\d{4}-\d{2}-\d{2}(?:T00:00(?::00(?:\.0+)?)?Z?)?$/;

export function showDate(
  value: string | null | undefined,
  options?: Intl.DateTimeFormatOptions
): string {
  if (!value) return '';
  const date = PLAIN_DAY.test(value) ? parseDateOnly(value) : new Date(value);
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString(undefined, options)
    : value;
}

/** When something happened: "Thu, Dec 17, 4:30 PM". */
export const shortTime = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

export const MONTH_DAY_YEAR = { month: 'short', day: 'numeric', year: 'numeric' } as const;

/** Something due today is not late until tomorrow. */
export const isPastDay = (day: string, today = todayIso()): boolean => day.slice(0, 10) < today;

/** The same day of the month, or its last day: Jan 31 and one month is Feb 28. */
export function addMonthsIso(day: string, months: number): string {
  const date = parseDateOnly(day);
  return date ? formatDateOnly(addMonthsClamped(date, months)) : day;
}

export function addDaysIso(day: string, days: number): string {
  const date = parseDateOnly(day);
  if (!date) return day;
  return formatDateOnly(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days));
}
