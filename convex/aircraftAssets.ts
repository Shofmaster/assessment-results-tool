import { query, mutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { clearable, editPatch } from "./lib/clearable";
import type { Doc, Id } from "./_generated/dataModel";
import { requireLogbookEnabled, requireProjectAccess } from "./_helpers";
import { sameTail } from "./lib/tailNumber";

async function assertAircraftTypeInProject(
  ctx: { db: any },
  aircraftTypeId: Id<"aircraftTypes"> | undefined,
  projectId: Id<"projects">,
) {
  if (!aircraftTypeId) return;
  const typeRow = await ctx.db.get(aircraftTypeId);
  if (!typeRow || typeRow.projectId !== projectId) {
    throw new ConvexError("Aircraft type must belong to the same project");
  }
}

type Aircraft = Doc<"aircraftAssets">;

async function allInProject(ctx: QueryCtx | MutationCtx, projectId: Id<"projects">): Promise<Aircraft[]> {
  return await ctx.db
    .query("aircraftAssets")
    .withIndex("by_projectId", (q) => q.eq("projectId", projectId))
    .collect();
}

/** Aircraft removed from the project are kept, with their records, but not listed. */
async function listAssetsForProject(ctx: QueryCtx | MutationCtx, projectId: Id<"projects">) {
  return (await allInProject(ctx, projectId)).filter((a) => a.status !== "archived");
}

/** A tail number can move to another airframe, so two different serials are two aircraft. */
const serialsDiffer = (a: { serial?: string }, b: { serial?: string }) => {
  const plain = (s?: string) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return Boolean(plain(a.serial) && plain(b.serial) && plain(a.serial) !== plain(b.serial));
};

/** Two copies of one aircraft split its squawks and due list between them. */
async function assertTailFree(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  aircraft: { tailNumber: string; serial?: string },
  self?: Id<"aircraftAssets">,
) {
  const same = (await allInProject(ctx, projectId)).filter(
    (a) => a._id !== self && sameTail(a.tailNumber, aircraft.tailNumber),
  );
  const listed = same.find((a) => a.status !== "archived");
  if (listed) throw new ConvexError(`${listed.tailNumber} is already in this project.`);
  const removed = same.find((a) => !serialsDiffer(a, aircraft));
  if (removed) {
    throw new ConvexError(
      `${removed.tailNumber} was removed from this project earlier. Restore it from Removed aircraft on the Fleet page.`,
    );
  }
}

/** List aircraft for Library linking/filtering (no logbook entitlement required). */
export const listByProjectForLibrary = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    try {
      await requireProjectAccess(ctx, args.projectId);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message === "Project not found" || message === "Not authorized: not the project owner") {
        return [];
      }
      throw error;
    }
    return listAssetsForProject(ctx, args.projectId);
  },
});

export const listByProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    try {
      await requireProjectAccess(ctx, args.projectId);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      // Avoid hard-crashing the Logbook page when a previously selected project
      // was deleted or the user no longer has access.
      if (message === "Project not found" || message === "Not authorized: not the project owner") {
        return [];
      }
      throw error;
    }
    return listAssetsForProject(ctx, args.projectId);
  },
});

export const get = query({
  args: { aircraftId: v.id("aircraftAssets") },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    const asset = await ctx.db.get(args.aircraftId);
    if (!asset) return null;
    await requireProjectAccess(ctx, asset.projectId);
    return asset;
  },
});

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    aircraftTypeId: v.optional(v.id("aircraftTypes")),
    tailNumber: v.string(),
    make: v.optional(v.string()),
    model: v.optional(v.string()),
    serial: v.optional(v.string()),
    operator: v.optional(v.string()),
    year: v.optional(v.number()),
    baselineTotalTime: v.optional(v.number()),
    baselineTotalCycles: v.optional(v.number()),
    baselineTotalLandings: v.optional(v.number()),
    baselineAsOfDate: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    const userId = await requireProjectAccess(ctx, args.projectId);
    await assertAircraftTypeInProject(ctx, args.aircraftTypeId, args.projectId);
    await assertTailFree(ctx, args.projectId, args);
    const now = new Date().toISOString();
    const id = await ctx.db.insert("aircraftAssets", {
      ...args,
      userId,
      status: "active",
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.patch(args.projectId, { updatedAt: now });
    return id;
  },
});

export const update = mutation({
  args: {
    aircraftId: v.id("aircraftAssets"),
    aircraftTypeId: v.optional(v.union(v.id("aircraftTypes"), v.null())),
    tailNumber: v.optional(v.string()),
    make: v.optional(v.string()),
    model: v.optional(v.string()),
    serial: v.optional(v.string()),
    operator: v.optional(v.string()),
    year: clearable(v.number()),
    baselineTotalTime: clearable(v.number()),
    baselineTotalCycles: clearable(v.number()),
    baselineTotalLandings: clearable(v.number()),
    baselineAsOfDate: clearable(v.string()),
    notes: v.optional(v.string()),
    status: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    const asset = await ctx.db.get(args.aircraftId);
    if (!asset) throw new ConvexError("Aircraft not found");
    await requireProjectAccess(ctx, asset.projectId);
    const { aircraftId, ...updates } = args;
    if (updates.aircraftTypeId) {
      await assertAircraftTypeInProject(ctx, updates.aircraftTypeId, asset.projectId);
    }
    if (updates.tailNumber && !sameTail(updates.tailNumber, asset.tailNumber)) {
      await assertTailFree(
        ctx,
        asset.projectId,
        { tailNumber: updates.tailNumber, serial: updates.serial ?? asset.serial },
        aircraftId,
      );
    }
    const patch = editPatch(updates);
    if (Object.keys(patch).length === 0) return aircraftId;
    const now = new Date().toISOString();
    patch.updatedAt = now;
    await ctx.db.patch(aircraftId, patch);
    await ctx.db.patch(asset.projectId, { updatedAt: now });
    return aircraftId;
  },
});

/** Every table whose rows belong to one aircraft, and what to call them. */
const RECORD_TABLES = [
  ["aircraftDiscrepancies", "squawks"],
  ["logbookEntries", "logbook entries"],
  ["logbookDraftEntries", "logbook drafts"],
  ["externalDueItems", "due items"],
  ["aircraftComponents", "components"],
  ["aircraftModifications", "modifications"],
  ["aircraftModificationEdges", "modification links"],
  ["complianceFindings", "compliance findings"],
  ["adWatchFindings", "AD findings"],
] as const;

/** Rows moved per call. The screen calls again until everything has moved. */
const MOVE_AT_ONCE = 200;

async function linkedForms(ctx: QueryCtx | MutationCtx, asset: Aircraft) {
  const rows = await ctx.db
    .query("form337Records")
    .withIndex("by_projectId", (q) => q.eq("projectId", asset.projectId))
    .collect();
  return rows.filter((r) => r.aircraftId === asset._id);
}

/** Manuals for this tail only. Unlinking one would make it apply to every aircraft. */
async function linkedManuals(ctx: QueryCtx | MutationCtx, asset: Aircraft) {
  const rows = await ctx.db
    .query("technicalPublications")
    .withIndex("by_projectId", (q) => q.eq("projectId", asset.projectId))
    .collect();
  return rows.filter((r) => r.aircraftIds?.includes(asset._id));
}

async function recordKinds(ctx: QueryCtx | MutationCtx, asset: Aircraft): Promise<string[]> {
  const kinds: string[] = [];
  for (const [table, name] of RECORD_TABLES) {
    const row = await ctx.db
      .query(table)
      .withIndex("by_aircraftId", (q) => q.eq("aircraftId", asset._id))
      .first();
    if (row) kinds.push(name);
  }
  if ((await linkedForms(ctx, asset)).length) kinds.push("Form 337 drafts");
  if ((await linkedManuals(ctx, asset)).length) kinds.push("linked manuals");
  return kinds;
}

async function loadAircraft(ctx: QueryCtx | MutationCtx, id: Id<"aircraftAssets">) {
  await requireLogbookEnabled(ctx);
  const asset = await ctx.db.get(id);
  if (!asset) throw new ConvexError("Aircraft not found");
  await requireProjectAccess(ctx, asset.projectId);
  return asset;
}

/** What removing an aircraft would mean, so the screen can say so before it is done. */
export const removalInfo = query({
  args: { aircraftId: v.id("aircraftAssets") },
  handler: async (ctx, { aircraftId }) => {
    await requireLogbookEnabled(ctx);
    const asset = await ctx.db.get(aircraftId);
    if (!asset) return null;
    await requireProjectAccess(ctx, asset.projectId);
    const twin = (await listAssetsForProject(ctx, asset.projectId)).find(
      (a) => a._id !== aircraftId && sameTail(a.tailNumber, asset.tailNumber) && !serialsDiffer(a, asset),
    );
    return {
      kinds: await recordKinds(ctx, asset),
      twin: twin ? { _id: twin._id, tailNumber: twin.tailNumber } : null,
    };
  },
});

/** Aircraft taken off the lists, with everything recorded on them kept. */
export const listRemoved = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    await requireLogbookEnabled(ctx);
    await requireProjectAccess(ctx, projectId);
    return (await allInProject(ctx, projectId))
      .filter((a) => a.status === "archived")
      .map((a) => ({ _id: a._id, tailNumber: a.tailNumber, make: a.make, model: a.model }));
  },
});

/**
 * Takes an aircraft off every list. One with nothing recorded on it is deleted.
 * One with records, or that Avianis would send again, is hidden and can be restored.
 */
export const remove = mutation({
  args: { aircraftId: v.id("aircraftAssets") },
  handler: async (ctx, { aircraftId }) => {
    const asset = await loadAircraft(ctx, aircraftId);
    const now = new Date().toISOString();
    const keep = Boolean(asset.avianisAircraftId) || (await recordKinds(ctx, asset)).length > 0;
    if (keep) await ctx.db.patch(aircraftId, { status: "archived", updatedAt: now });
    else await ctx.db.delete(aircraftId);
    await ctx.db.patch(asset.projectId, { updatedAt: now });
    return { kept: keep };
  },
});

export const restore = mutation({
  args: { aircraftId: v.id("aircraftAssets") },
  handler: async (ctx, { aircraftId }) => {
    const asset = await loadAircraft(ctx, aircraftId);
    if (asset.status !== "archived") return;
    const listed = (await listAssetsForProject(ctx, asset.projectId)).find((a) =>
      sameTail(a.tailNumber, asset.tailNumber),
    );
    if (listed) throw new ConvexError(`${listed.tailNumber} is already in this project.`);
    await ctx.db.patch(aircraftId, { status: "active", updatedAt: new Date().toISOString() });
  },
});

/**
 * Two copies of one aircraft become one: everything recorded on `aircraftId`
 * moves to `into`, then the empty copy goes. Call until `done`.
 */
export const combine = mutation({
  args: { aircraftId: v.id("aircraftAssets"), into: v.id("aircraftAssets") },
  handler: async (ctx, { aircraftId, into }) => {
    const from = await loadAircraft(ctx, aircraftId);
    const to = await ctx.db.get(into);
    if (!to || to._id === from._id || to.projectId !== from.projectId) {
      throw new ConvexError("Choose the other copy of this aircraft.");
    }
    if (!sameTail(from.tailNumber, to.tailNumber)) {
      throw new ConvexError("Only two copies of the same tail number can be combined.");
    }
    if (serialsDiffer(from, to)) {
      throw new ConvexError("These have different serial numbers. Correct the wrong one first.");
    }

    let left = MOVE_AT_ONCE;
    for (const [table] of RECORD_TABLES) {
      const rows = await ctx.db
        .query(table)
        .withIndex("by_aircraftId", (q) => q.eq("aircraftId", aircraftId))
        .take(left);
      for (const row of rows) {
        if ("adNumber" in row) {
          // Both copies were checked for ADs, so keep the finding somebody has dealt with.
          const theirs = await ctx.db
            .query("adWatchFindings")
            .withIndex("by_aircraftId_adNumber", (q) => q.eq("aircraftId", into).eq("adNumber", row.adNumber))
            .first();
          if (theirs) {
            const extra = theirs.status === "new" && row.status !== "new" ? theirs : row;
            await ctx.db.delete(extra._id);
            if (extra === row) continue;
          }
        }
        await ctx.db.patch(row._id, { aircraftId: into });
      }
      left -= rows.length;
      if (left <= 0) return { done: false };
    }
    for (const form of await linkedForms(ctx, from)) await ctx.db.patch(form._id, { aircraftId: into });
    for (const manual of await linkedManuals(ctx, from)) {
      const others = manual.aircraftIds!.filter((id) => id !== aircraftId && id !== into);
      await ctx.db.patch(manual._id, { aircraftIds: [...others, into] });
    }

    // Keep whatever only the copy knew. Times stay with the date they were true on.
    const { _id, _creationTime, projectId, userId, status, createdAt, updatedAt, ...known } = from;
    const {
      baselineTotalTime, baselineTotalCycles, baselineTotalLandings, baselineAsOfDate,
      currentTotalTime, currentTotalCycles, currentTotalLandings, currentAsOfDate,
      recordLinks, ...single
    } = known;
    const patch: Partial<Aircraft> = {};
    const fill = (group: Partial<Aircraft>) => {
      if (Object.keys(group).every((key) => to[key as keyof Aircraft] === undefined)) Object.assign(patch, group);
    };
    for (const [key, value] of Object.entries(single)) fill({ [key]: value });
    fill({ baselineTotalTime, baselineTotalCycles, baselineTotalLandings, baselineAsOfDate });
    fill({ currentTotalTime, currentTotalCycles, currentTotalLandings, currentAsOfDate });
    const links = to.recordLinks ?? [];
    const more = (recordLinks ?? []).filter((l) => !links.some((have) => have.url === l.url));
    if (more.length) patch.recordLinks = [...links, ...more];

    const now = new Date().toISOString();
    await ctx.db.patch(into, { ...patch, updatedAt: now });
    await ctx.db.delete(aircraftId);
    await ctx.db.patch(projectId, { updatedAt: now });
    return { done: true };
  },
});
