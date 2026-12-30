import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { displayName, requireLogbookEnabled, requireProjectAccess } from "./_helpers";
import { flowChanges } from "./lib/squawkFlow";

const MAX_SAVED = 100_000;

async function loadSquawk(ctx: QueryCtx | MutationCtx, id: Id<"aircraftDiscrepancies">) {
  const squawk = await ctx.db.get(id);
  if (!squawk) throw new ConvexError("Squawk not found");
  const userId = await requireProjectAccess(ctx, squawk.projectId);
  return { squawk, userId };
}

/** One squawk, its aircraft, and how far its guided flow has got. */
export const get = query({
  args: { discrepancyId: v.id("aircraftDiscrepancies") },
  handler: async (ctx, { discrepancyId }) => {
    const row = await ctx.db.get(discrepancyId);
    if (!row) return null;
    const userId = await requireProjectAccess(ctx, row.projectId);
    const aircraft = await ctx.db.get(row.aircraftId);
    if (!aircraft) return null;
    return {
      _id: row._id,
      projectId: row.projectId,
      source: row.source,
      status: row.status,
      description: row.description,
      ataChapter: row.ataChapter,
      melItem: row.melItem,
      location: row.location,
      partNumbers: row.partNumbers,
      aircraft: {
        _id: aircraft._id,
        tailNumber: aircraft.tailNumber,
        make: aircraft.make,
        model: aircraft.model,
        serial: aircraft.serial,
      },
      flow: row.flow ?? null,
      /** Set when it was somebody else who last recorded something. */
      otherPerson: row.flow?.lastBy && row.flow.lastBy.userId !== userId ? row.flow.lastBy : null,
    };
  },
});

/** Unfinished squawks on one aircraft, newest first, for picking up where you left off. */
export const listOpen = query({
  args: { projectId: v.id("projects"), aircraftId: v.id("aircraftAssets") },
  handler: async (ctx, { projectId, aircraftId }) => {
    await requireProjectAccess(ctx, projectId);
    const rows = await ctx.db
      .query("aircraftDiscrepancies")
      .withIndex("by_aircraftId", (q) => q.eq("aircraftId", aircraftId))
      .order("desc")
      .take(300);
    return rows
      .filter((r) => r.projectId === projectId)
      .filter((r) => (r.status === "open" || r.status === "deferred") && !r.flow?.finishedAt)
      .sort((a, b) => Number(Boolean(b.flow)) - Number(Boolean(a.flow)))
      .slice(0, 20)
      .map((r) => ({
        _id: r._id,
        description: r.description.slice(0, 200),
        status: r.status,
        started: Boolean(r.flow),
      }));
  },
});

/**
 * Earlier squawks and logbook entries on the same aircraft that read alike, then
 * what fixed the same thing on the project's other aircraft of the same model.
 */
export const past = query({
  args: { discrepancyId: v.id("aircraftDiscrepancies") },
  handler: async (ctx, { discrepancyId }) => {
    const { squawk } = await loadSquawk(ctx, discrepancyId);
    const { projectId, aircraftId } = squawk;
    const words = squawk.description.slice(0, 300);
    const squawks = await ctx.db
      .query("aircraftDiscrepancies")
      .withSearchIndex("by_description", (q) =>
        q.search("description", words).eq("projectId", projectId).eq("aircraftId", aircraftId),
      )
      .take(8);
    const entries = await ctx.db
      .query("logbookEntries")
      .withSearchIndex("by_rawText", (q) =>
        q.search("rawText", words).eq("projectId", projectId).eq("aircraftId", aircraftId),
      )
      .take(3);
    const alike = await ctx.db
      .query("aircraftDiscrepancies")
      .withSearchIndex("by_description", (q) =>
        q.search("description", words).eq("projectId", projectId),
      )
      .take(40);
    const model = (a: { make?: string; model?: string } | null) =>
      a?.model ? `${a.make ?? ""} ${a.model}`.trim().toLowerCase() : "";
    const ours = model(await ctx.db.get(aircraftId));
    const sisters = [];
    for (const s of ours ? alike : []) {
      if (sisters.length === 3) break;
      const fix = s.flow?.finishedAt && s.flow.outcome === "fixed" && s.flow.writeUp?.correctiveAction;
      if (!fix || s.aircraftId === aircraftId) continue;
      const aircraft = await ctx.db.get(s.aircraftId);
      if (!aircraft || model(aircraft) !== ours) continue;
      sisters.push({
        id: String(s._id),
        date: s.flow!.finishedAt!.slice(0, 10),
        problem: s.description.slice(0, 300),
        fix: fix.slice(0, 600),
        otherAircraft: aircraft.tailNumber,
      });
    }
    return [
      ...squawks
        .filter((s) => s._id !== discrepancyId && s.flow?.finishedAt)
        .slice(0, 3)
        .map((s) => ({
          id: String(s._id),
          date: s.flow!.finishedAt!.slice(0, 10),
          problem: s.description.slice(0, 300),
          fix: (s.flow!.writeUp?.correctiveAction ?? "").slice(0, 600),
        })),
      ...entries.map((e) => ({
        id: String(e._id),
        date: e.entryDate ?? "",
        problem: "",
        fix: (e.workPerformed || e.rawText).slice(0, 600),
      })),
      ...sisters,
    ];
  },
});

/** Saves the fields that changed, so two open windows do not undo each other's work. */
export const save = mutation({
  args: { discrepancyId: v.id("aircraftDiscrepancies"), changes: flowChanges },
  handler: async (ctx, { discrepancyId, changes }) => {
    const { squawk, userId } = await loadSquawk(ctx, discrepancyId);
    if (squawk.flow?.finishedAt) throw new ConvexError("This squawk is finished. Reopen it to change it.");
    const now = new Date().toISOString();
    const lastBy = { userId, name: await displayName(ctx, userId), at: now };
    const flow = { startedAt: now, ...squawk.flow, ...changes, lastBy };
    if (JSON.stringify(flow).length > MAX_SAVED) throw new ConvexError("That is too much to save on one squawk.");
    await ctx.db.patch(discrepancyId, { flow, updatedAt: now });
  },
});

/**
 * Marks AeroGap's copy of the squawk finished. It signs nothing: the record
 * that counts is the one the mechanic saves and signs in the shop's own system.
 */
export const finish = mutation({
  args: {
    discrepancyId: v.id("aircraftDiscrepancies"),
    /** Also leave a draft with the aircraft's staged logbook entries. */
    logbookDraft: v.boolean(),
    /** The mechanic's own date, as the server's may be a day off. */
    today: v.string(),
  },
  handler: async (ctx, { discrepancyId, logbookDraft, today }) => {
    const { squawk, userId } = await loadSquawk(ctx, discrepancyId);
    const flow = squawk.flow;
    if (flow?.finishedAt) return;
    const writeUp = flow?.writeUp;
    if (!flow || !writeUp?.correctiveAction.trim()) throw new ConvexError("Write it up first.");
    if (!flow.outcome) throw new ConvexError("Say how it ended first: fixed, could not duplicate or deferred.");
    const deferred = flow.outcome === "deferred";
    if (deferred && !flow.deferral?.item.trim()) {
      throw new ConvexError("Enter the MEL item or other authority for the deferral first.");
    }
    if (deferred && !flow.deferral?.expires && !flow.deferral?.noExpiry) {
      throw new ConvexError("Enter the date the deferral expires in step 2, or tick No expiry date.");
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new ConvexError("Invalid date");

    const now = new Date().toISOString();
    let draftId = squawk.logbookDraftEntryId;
    if (logbookDraft) {
      await requireLogbookEnabled(ctx);
      const entry = {
        rawText: `Discrepancy: ${writeUp.discrepancy}\n\nCorrective action: ${writeUp.correctiveAction}`,
        entryDate: today,
        workPerformed: writeUp.correctiveAction,
        ataChapter: squawk.ataChapter,
        // Whoever signs the entry adds this. A draft must not claim it.
        returnToServiceStatement: undefined,
        hasReturnToService: false,
        entryType: "maintenance",
        userVerified: false,
        updatedAt: now,
      };
      if (draftId && (await ctx.db.get(draftId))) await ctx.db.patch(draftId, entry);
      else {
        draftId = await ctx.db.insert("logbookDraftEntries", {
          projectId: squawk.projectId,
          userId,
          aircraftId: squawk.aircraftId,
          sourceDiscrepancyId: discrepancyId,
          createdAt: now,
          ...entry,
        });
      }
    }

    // A synced squawk keeps the status its own system gives it.
    const ours = squawk.source === "manual";
    await ctx.db.patch(discrepancyId, {
      flow: { ...flow, waiting: null, finishedAt: now, statusBefore: squawk.status },
      logbookDraftEntryId: draftId,
      updatedAt: now,
      ...(ours ? { status: deferred ? "deferred" : "resolved" } : {}),
      ...(ours && deferred
        ? {
            melItem: flow.deferral!.item.trim(),
            deferralCategory: flow.deferral!.category.trim() || undefined,
            deferralExpiresAt: flow.deferral!.expires || undefined,
          }
        : {}),
    });
  },
});

export const reopen = mutation({
  args: { discrepancyId: v.id("aircraftDiscrepancies") },
  handler: async (ctx, { discrepancyId }) => {
    const { squawk } = await loadSquawk(ctx, discrepancyId);
    if (!squawk.flow?.finishedAt) return;
    const { finishedAt: _finishedAt, statusBefore, ...flow } = squawk.flow;
    await ctx.db.patch(discrepancyId, {
      flow,
      updatedAt: new Date().toISOString(),
      ...(squawk.source === "manual" ? { status: statusBefore ?? "open" } : {}),
    });
  },
});
