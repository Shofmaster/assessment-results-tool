/**
 * Pairs due items read again with the ones already stored, so an update changes
 * an item instead of adding a second copy. Used by the server to save and by
 * the screens to show what will change, so both always agree.
 */

export interface DueKey {
  title: string;
  /** The tracking system's own task number, such as "282653". */
  itemNumber?: string;
  ataChapter?: string;
}

const squash = (text: string | undefined) => (text ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const numberOf = (item: DueKey) => squash(item.itemNumber) || squash(item.ataChapter);

/**
 * For each incoming item, the index of the stored item it is, or -1 when new.
 * One source may give the full task number and another only its chapter, so a
 * shorter number matches a longer one that starts with it, if only one does.
 * Two different numbers are never the same item, whatever the titles say.
 */
export function matchDue(stored: DueKey[], incoming: DueKey[]): number[] {
  const free = new Map<string, number[]>();
  stored.forEach((item, i) => {
    const title = squash(item.title);
    free.set(title, [...(free.get(title) ?? []), i]);
  });
  const result = incoming.map(() => -1);
  const claim = (n: number, title: string, i: number) => {
    result[n] = i;
    free.set(title, (free.get(title) ?? []).filter((x) => x !== i));
  };

  incoming.forEach((item, n) => {
    const title = squash(item.title);
    const same = (free.get(title) ?? []).find((i) => numberOf(stored[i]) === numberOf(item));
    if (same !== undefined) claim(n, title, same);
  });
  incoming.forEach((item, n) => {
    if (result[n] >= 0) return;
    const title = squash(item.title);
    const number = numberOf(item);
    const close = (free.get(title) ?? []).filter((i) => {
      const other = numberOf(stored[i]);
      return other.startsWith(number) || number.startsWith(other);
    });
    if (close.length === 1) claim(n, title, close[0]);
  });
  return result;
}

const WHEN = ["nextDueDate", "nextDueHours", "nextDueCycles", "nextDueLandings"] as const;

interface DueWhen {
  nextDueDate?: string;
  nextDueHours?: number;
  nextDueCycles?: number;
  nextDueLandings?: number;
}

/** The same limit read twice. Hours read off a page are rounded. */
export const sameLimit = (a: string | number | undefined, b: string | number | undefined) =>
  typeof a === "number" && typeof b === "number" ? Math.abs(a - b) <= 0.11 : a === b;

/** Two sources agree when they share a limit and no limit they both give differs. */
function agree(a: DueWhen, b: DueWhen): boolean {
  const both = WHEN.filter((field) => a[field] !== undefined && b[field] !== undefined);
  return both.length > 0 && both.every((field) => sameLimit(a[field], b[field]));
}

/**
 * One row for each due item, when a shop keeps the same list from two sources.
 * Sources that agree become one row with every limit either gives. When they
 * differ, the later list wins if both number the task. Otherwise both stay, as
 * a person has to say which is right.
 */
export function withoutRepeats<
  T extends DueKey & DueWhen & { aircraftId: string; provider: string; reportAsOfDate: string },
>(rows: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = `${row.aircraftId}|${row.provider}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const kept = new Map<string, T[]>();
  for (const group of groups.values()) {
    const others = kept.get(group[0].aircraftId) ?? [];
    const matches = matchDue(others, group);
    const added: T[] = [];
    group.forEach((row, n) => {
      const other = others[matches[n]];
      if (!other) {
        added.push(row);
        return;
      }
      const [late, early] = row.reportAsOfDate > other.reportAsOfDate ? [row, other] : [other, row];
      if (agree(row, other)) {
        const merged = { ...late };
        for (const field of WHEN) Object.assign(merged, { [field]: late[field] ?? early[field] });
        others[matches[n]] = merged;
      } else if (late.reportAsOfDate > early.reportAsOfDate && numberOf(row) && numberOf(other)) {
        others[matches[n]] = late;
      } else {
        added.push(row);
      }
    });
    kept.set(group[0].aircraftId, [...others, ...added]);
  }
  return [...kept.values()].flat();
}

/** Tells one logbook entry from another, so importing a file twice adds nothing. */
export function logbookKey(entry: {
  entryDate?: string;
  workPerformed?: string;
  rawText: string;
  totalTimeAtEntry?: number;
}): string {
  return [
    entry.entryDate ?? "",
    squash(entry.workPerformed || entry.rawText),
    entry.totalTimeAtEntry ?? "",
  ].join("|");
}
