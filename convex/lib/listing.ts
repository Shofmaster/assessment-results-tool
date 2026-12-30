/**
 * Lists that stop at a cap keep the newest rows, so a busy shop still sees
 * this week's work, and give them back oldest first as screens expect.
 */
import type { GenericDocument } from "convex/server";

interface Ordered<Doc> {
  order(order: "asc" | "desc"): { take(n: number): Promise<Doc[]> };
}

export async function newest<Doc extends GenericDocument>(query: Ordered<Doc>, cap: number) {
  return (await query.order("desc").take(cap)).reverse();
}

/** The same rows once, oldest first, when lists that overlap are joined. */
export function mergeOldestFirst<Doc extends { _id: string; _creationTime: number }>(...lists: Doc[][]) {
  const byId = new Map<string, Doc>();
  for (const row of lists.flat()) byId.set(row._id, row);
  return [...byId.values()].sort((a, b) => a._creationTime - b._creationTime);
}
