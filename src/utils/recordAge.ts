import { daysBetween, parseDateOnly } from './dueForecast';

/** A due list older than this is worth checking again. */
export const OLD_AFTER_DAYS = 7;

const age = (day: string | null, today: Date) => {
  const date = day ? parseDateOnly(day) : null;
  return date ? Math.max(0, daysBetween(date, today)) : null;
};

/** "today", "yesterday" or "12 days ago". */
export function ageText(day: string | null, today = new Date()): string {
  const days = age(day, today);
  if (days === null) return 'on an unknown date';
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

export function isOld(day: string | null, today = new Date()): boolean {
  return (age(day, today) ?? 0) > OLD_AFTER_DAYS;
}
