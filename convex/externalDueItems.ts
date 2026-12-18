import { mutation, query, type MutationCtx } from "./_generated/server";
import { ConvexError, v, type Infer } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { requireProjectAccess } from "./_helpers";
import { matchDue } from "./lib/dueMatch";
import { assertInProject } from "./lib/tenantScope";

const MAX_ITEMS_PER_IMPORT = 2000;

const itemValidator = v.object({
  aircraftId: v.id("aircraftAssets"),
  title: v.string(),
  itemNumber: v.optional(v.string()),
  ataChapter: v.optional(v.string()),
  intervalText: v.optional(v.string()),
  lastDoneDate: v.optional(v.string()),
  lastDoneHours: v.optional(v.number()),
  lastDoneCycles: v.optional(v.number()),
  nextDueDate: v.optional(v.string()),
  nextDueHours: v.optional(v.number()),
  nextDueCycles: v.optional(v.number()),
  nextDueLandings: v.optional(v.number()),
  remainingText: v.optional(v.string()),
});

type Args = {
  projectId: Id<"projects">;
  provider: string;
  asOf: string;
  complete: boolean;
  items: Infer<typeof itemValidator>[];
};

async function saveItems(ctx: MutationCtx, { projectId, provider, asOf, complete, items }: Args) {
  const userId = await requireProjectAccess(ctx, projectId);
  if (items.length > MAX_ITEMS_PER_IMPORT) {
    throw new ConvexError(`Import too large: ${items.length} rows (max ${MAX_ITEMS_PER_IMPORT}).`);
  }
  const createdAt = new Date().toISOString();
  const importBatchId = `${provider}_${Date.now().toString(36)}`;
  const result = { added: 0, updated: 0, removed: 0, older: 0 };

  for (const aircraftId of new Set(items.map((i) => i.aircraftId))) {
    await assertInProject(ctx, projectId, aircraftId, "Aircraft");
    const incoming = items.filter((i) => i.aircraftId === aircraftId);
    const stored = (
      await ctx.db
        .query("externalDueItems")
        .withIndex("by_aircraftId", (q) => q.eq("aircraftId", aircraftId))
        .collect()
    ).filter((row) => row.provider === provider);
    const seen = (row: (typeof stored)[number]) =>
      row.reportAsOfDate ?? row.createdAt.slice(0, 10);

    const matches = matchDue(stored, incoming);
    for (const [n, item] of incoming.entries()) {
      const old = stored[matches[n]];
      const row = {
        projectId,
        userId,
        provider,
        importBatchId,
        reportAsOfDate: asOf,
        createdAt,
        ...item,
      };
      if (!old) {
        await ctx.db.insert("externalDueItems", row);
        result.added += 1;
      } else if (seen(old) > asOf) {
        result.older += 1;
      } else {
        // A page shows fewer columns than a report, so keep what it leaves out.
        // What is due is replaced whole: an old date must not outlive a new one.
        await ctx.db.replace(old._id, {
          ...row,
          itemNumber: item.itemNumber ?? old.itemNumber,
          ataChapter: item.ataChapter ?? old.ataChapter,
          intervalText: item.intervalText ?? old.intervalText,
          lastDoneDate: item.lastDoneDate ?? old.lastDoneDate,
          lastDoneHours: item.lastDoneHours ?? old.lastDoneHours,
          lastDoneCycles: item.lastDoneCycles ?? old.lastDoneCycles,
        });
        result.updated += 1;
      }
    }
    if (!complete) continue;
    const kept = new Set(matches);
    for (const [i, old] of stored.entries()) {
      if (kept.has(i) || seen(old) > asOf) continue;
      await ctx.db.delete(old._id);
      result.removed += 1;
    }
  }
  return { importBatchId, ...result };
}

/**
 * Save due items read from a report or from the page open in the shop's
 * software. Items already stored are updated. With `complete`, items this
 * provider no longer lists are removed, but only for the aircraft it covers.
 */
export const save = mutation({
  args: {
    projectId: v.id("projects"),
    provider: v.union(
      v.literal("camp"),
      v.literal("veryon"),
      v.literal("traxxall"),
      v.literal("corridor"),
      v.literal("generic"),
    ),
    asOf: v.string(),
    complete: v.boolean(),
    items: v.array(itemValidator),
  },
  handler: async (ctx, args) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.asOf)) throw new ConvexError("Give the date of the due list.");
    return await saveItems(ctx, args);
  },
});

/** Kept for open browser tabs from before `save`. */
export const replaceForProvider = mutation({
  args: {
    projectId: v.id("projects"),
    provider: v.string(),
    reportAsOfDate: v.optional(v.string()),
    items: v.array(itemValidator),
  },
  handler: async (ctx, { reportAsOfDate, ...args }) => {
    const asOf = reportAsOfDate ?? new Date().toISOString().slice(0, 10);
    const r = await saveItems(ctx, { ...args, asOf, complete: true });
    return { importBatchId: r.importBatchId, inserted: r.added + r.updated, replaced: r.updated + r.removed };
  },
});

export const listByProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await requireProjectAccess(ctx, args.projectId);
    return await ctx.db
      .query("externalDueItems")
      .withIndex("by_projectId", (q) => q.eq("projectId", args.projectId))
      .collect();
  },
});

/** Remove one aircraft's items last seen before a date, or all of that provider's. */
export const removeOld = mutation({
  args: {
    aircraftId: v.id("aircraftAssets"),
    provider: v.string(),
    before: v.optional(v.string()),
  },
  handler: async (ctx, { aircraftId, provider, before }) => {
    const aircraft = await ctx.db.get(aircraftId);
    if (!aircraft) throw new ConvexError("Aircraft not found");
    await requireProjectAccess(ctx, aircraft.projectId);
    const rows = await ctx.db
      .query("externalDueItems")
      .withIndex("by_aircraftId", (q) => q.eq("aircraftId", aircraftId))
      .collect();
    let removed = 0;
    for (const row of rows) {
      if (row.provider !== provider) continue;
      if (before && (row.reportAsOfDate ?? row.createdAt.slice(0, 10)) >= before) continue;
      await ctx.db.delete(row._id);
      removed += 1;
    }
    return { removed };
  },
});
