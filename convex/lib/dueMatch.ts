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
