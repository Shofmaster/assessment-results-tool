import { query, mutation } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { requireLogbookEnabled, requireProjectAccess } from "./_helpers";
import { logbookKey } from "./lib/dueMatch";
import { logbookDetails } from "./lib/logbookDetails";
import { assertInProject } from "./lib/tenantScope";

const entryValidator = v.object({
  aircraftId: v.id("aircraftAssets"),
  sourceDocumentId: v.optional(v.id("documents")),
  sourcePage: v.optional(v.number()),
  rawText: v.string(),
  entryDate: v.optional(v.string()),
  workPerformed: v.optional(v.string()),
  ataChapter: v.optional(v.string()),
  adReferences: v.optional(v.array(v.string())),
  sbReferences: v.optional(v.array(v.string())),
  adSbReferences: v.optional(v.array(v.string())),
  totalTimeAtEntry: v.optional(v.number()),
  totalCyclesAtEntry: v.optional(v.number()),
  totalLandingsAtEntry: v.optional(v.number()),
  signerName: v.optional(v.string()),
  signerCertNumber: v.optional(v.string()),
  signerCertType: v.optional(v.string()),
  returnToServiceStatement: v.optional(v.string()),
  hasReturnToService: v.optional(v.boolean()),
  entryType: v.optional(v.string()),
  confidence: v.optional(v.number()),
  fieldConfidence: v.optional(v.any()),
  userVerified: v.optional(v.boolean()),
  bookVolume: v.optional(v.string()),
  ...logbookDetails,
});

export const listByAircraft = query({
  args: {
    projectId: v.id("projects"),
    aircraftId: v.id("aircraftAssets"),
  },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    await requireProjectAccess(ctx, args.projectId);
    // The aircraft id is client-supplied: only ever return this project's rows.
    const entries = await ctx.db
      .query("logbookEntries")
      .withIndex("by_aircraftId_entryDate", (q) => q.eq("aircraftId", args.aircraftId))
      .collect();
    return entries.filter((e) => e.projectId === args.projectId);
  },
});

export const listByProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    await requireProjectAccess(ctx, args.projectId);
    return ctx.db
      .query("logbookEntries")
      .withIndex("by_projectId", (q) => q.eq("projectId", args.projectId))
      .collect();
  },
});

export const get = query({
  args: { entryId: v.id("logbookEntries") },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    const entry = await ctx.db.get(args.entryId);
    if (!entry) return null;
    await requireProjectAccess(ctx, entry.projectId);
    return entry;
  },
});

export const search = query({
  args: {
    projectId: v.id("projects"),
    aircraftId: v.optional(v.id("aircraftAssets")),
    searchText: v.optional(v.string()),
    entryType: v.optional(v.string()),
    bookVolume: v.optional(v.string()),
    dateFrom: v.optional(v.string()),
    dateTo: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    await requireProjectAccess(ctx, args.projectId);

    let entries = args.aircraftId
      ? await ctx.db
          .query("logbookEntries")
          .withIndex("by_aircraftId", (q) => q.eq("aircraftId", args.aircraftId!))
          .collect()
      : await ctx.db
          .query("logbookEntries")
          .withIndex("by_projectId", (q) => q.eq("projectId", args.projectId))
          .collect();
    // The aircraft id is client-supplied: only ever return this project's rows.
    entries = entries.filter((e) => e.projectId === args.projectId);

    if (args.entryType) {
      entries = entries.filter((e) => e.entryType === args.entryType);
    }
    if (args.bookVolume) {
      entries = entries.filter((e) => (e.bookVolume ?? "airframe") === args.bookVolume);
    }
    if (args.dateFrom) {
      entries = entries.filter((e) => e.entryDate && e.entryDate >= args.dateFrom!);
    }
    if (args.dateTo) {
      entries = entries.filter((e) => e.entryDate && e.entryDate <= args.dateTo!);
    }
    if (args.searchText) {
      const lower = args.searchText.toLowerCase();
      entries = entries.filter(
        (e) =>
          e.rawText.toLowerCase().includes(lower) ||
          (e.workPerformed && e.workPerformed.toLowerCase().includes(lower)) ||
          (e.signerName && e.signerName.toLowerCase().includes(lower)) ||
          (e.adReferences && e.adReferences.some((r) => r.toLowerCase().includes(lower))) ||
          (e.sbReferences && e.sbReferences.some((r) => r.toLowerCase().includes(lower))) ||
          (e.adSbReferences && e.adSbReferences.some((r) => r.toLowerCase().includes(lower)))
      );
    }
    return entries;
  },
});

export const addBatch = mutation({
  args: {
    projectId: v.id("projects"),
    entries: v.array(entryValidator),
    /** For imports: leave out entries the aircraft already has. */
    skipExisting: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    const userId = await requireProjectAccess(ctx, args.projectId);
    const have = new Set<string>();
    for (const aircraftId of new Set(args.entries.map((e) => e.aircraftId))) {
      await assertInProject(ctx, args.projectId, aircraftId, "Aircraft");
      if (!args.skipExisting) continue;
      const stored = await ctx.db
        .query("logbookEntries")
        .withIndex("by_aircraftId", (q) => q.eq("aircraftId", aircraftId))
        .collect();
      for (const entry of stored) have.add(`${aircraftId}|${logbookKey(entry)}`);
    }
    const now = new Date().toISOString();
    const ids: string[] = [];
    for (const entry of args.entries) {
      if (args.skipExisting) {
        const key = `${entry.aircraftId}|${logbookKey(entry)}`;
        if (have.has(key)) continue;
        have.add(key);
      }
      const id = await ctx.db.insert("logbookEntries", {
        projectId: args.projectId,
        userId,
        ...entry,
        createdAt: now,
        updatedAt: now,
      });
      ids.push(id);
    }
    await ctx.db.patch(args.projectId, { updatedAt: now });
    return ids;
  },
});

export const update = mutation({
  args: {
    entryId: v.id("logbookEntries"),
    entryDate: v.optional(v.string()),
    workPerformed: v.optional(v.string()),
    ataChapter: v.optional(v.string()),
    adReferences: v.optional(v.array(v.string())),
    sbReferences: v.optional(v.array(v.string())),
    adSbReferences: v.optional(v.array(v.string())),
    totalTimeAtEntry: v.optional(v.number()),
    totalCyclesAtEntry: v.optional(v.number()),
    totalLandingsAtEntry: v.optional(v.number()),
    signerName: v.optional(v.string()),
    signerCertNumber: v.optional(v.string()),
    signerCertType: v.optional(v.string()),
    returnToServiceStatement: v.optional(v.string()),
    hasReturnToService: v.optional(v.boolean()),
    entryType: v.optional(v.string()),
    userVerified: v.optional(v.boolean()),
    bookVolume: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    const entry = await ctx.db.get(args.entryId);
    if (!entry) throw new ConvexError("Logbook entry not found");
    await requireProjectAccess(ctx, entry.projectId);
    const { entryId, ...updates } = args;
    const patch: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(updates)) {
      if (val !== undefined) patch[key] = val;
    }
    if (Object.keys(patch).length === 0) return entryId;
    if ((patch.adReferences === undefined || (Array.isArray(patch.adReferences) && patch.adReferences.length === 0)) &&
        (patch.sbReferences === undefined || (Array.isArray(patch.sbReferences) && patch.sbReferences.length === 0)) &&
        patch.adSbReferences !== undefined &&
        Array.isArray(patch.adSbReferences)) {
      patch.adReferences = patch.adSbReferences.filter((ref) => /^AD\b/i.test(ref));
      patch.sbReferences = patch.adSbReferences.filter((ref) => /^SB\b/i.test(ref));
    }
    if ((patch.adReferences !== undefined || patch.sbReferences !== undefined) &&
        patch.adSbReferences === undefined) {
      const adRefs = Array.isArray(patch.adReferences) ? patch.adReferences : [];
      const sbRefs = Array.isArray(patch.sbReferences) ? patch.sbReferences : [];
      patch.adSbReferences = Array.from(new Set([...adRefs, ...sbRefs]));
    }
    patch.updatedAt = new Date().toISOString();
    await ctx.db.patch(entryId, patch);
    return entryId;
  },
});

export const remove = mutation({
  args: { entryId: v.id("logbookEntries") },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    const entry = await ctx.db.get(args.entryId);
    if (!entry) throw new ConvexError("Logbook entry not found");
    await requireProjectAccess(ctx, entry.projectId);
    await ctx.db.delete(args.entryId);
  },
});

// ─── Gap detection ────────────────────────────────────────────────────────────

/**
 * Returns pairs of consecutive entries (sorted by entryDate) where the gap
 * between them exceeds thresholdDays. Entries with no date are excluded.
 */
export const detectGaps = query({
  args: {
    projectId: v.id("projects"),
    aircraftId: v.id("aircraftAssets"),
    thresholdDays: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    await requireProjectAccess(ctx, args.projectId);
    const threshold = args.thresholdDays ?? 90;

    const entries = await ctx.db
      .query("logbookEntries")
      .withIndex("by_aircraftId_entryDate", (q) => q.eq("aircraftId", args.aircraftId))
      .collect();

    // Filter entries that have a parseable date and sort chronologically.
    const dated = entries
      .filter((e) => e.entryDate && e.projectId === args.projectId)
      .sort((a, b) => (a.entryDate! < b.entryDate! ? -1 : a.entryDate! > b.entryDate! ? 1 : 0));

    const gaps: Array<{
      beforeEntryId: string;
      afterEntryId: string;
      beforeDate: string;
      afterDate: string;
      gapDays: number;
    }> = [];

    for (let i = 0; i + 1 < dated.length; i++) {
      const before = dated[i];
      const after = dated[i + 1];
      const msPerDay = 86_400_000;
      const gapMs = new Date(after.entryDate!).getTime() - new Date(before.entryDate!).getTime();
      const gapDays = Math.round(gapMs / msPerDay);
      if (gapDays > threshold) {
        gaps.push({
          beforeEntryId: before._id,
          afterEntryId: after._id,
          beforeDate: before.entryDate!,
          afterDate: after.entryDate!,
          gapDays,
        });
      }
    }

    return gaps;
  },
});

// ─── Total-time continuity check ──────────────────────────────────────────────

const CONTINUITY_MAX_DELTA_HOURS = 500;

/**
 * Returns entries where totalTimeAtEntry is inconsistent with the previous entry:
 * - Any decrease (physically impossible without a rebuild/overhaul)
 * - Increases > CONTINUITY_MAX_DELTA_HOURS (likely a missing logbook page)
 */
export const checkContinuity = query({
  args: {
    projectId: v.id("projects"),
    aircraftId: v.id("aircraftAssets"),
  },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    await requireProjectAccess(ctx, args.projectId);

    const entries = await ctx.db
      .query("logbookEntries")
      .withIndex("by_aircraftId_entryDate", (q) => q.eq("aircraftId", args.aircraftId))
      .collect();

    // Sort by date, keep only entries that have totalTimeAtEntry and belong to this project.
    const timed = entries
      .filter((e) => e.totalTimeAtEntry !== undefined && e.entryDate && e.projectId === args.projectId)
      .sort((a, b) => (a.entryDate! < b.entryDate! ? -1 : a.entryDate! > b.entryDate! ? 1 : 0));

    const warnings: Array<{
      entryId: string;
      entryDate: string;
      previousTotalTime: number;
      currentTotalTime: number;
      deltaHours: number;
    }> = [];

    for (let i = 1; i < timed.length; i++) {
      const prev = timed[i - 1];
      const curr = timed[i];
      const delta = curr.totalTimeAtEntry! - prev.totalTimeAtEntry!;
      if (delta < 0 || delta > CONTINUITY_MAX_DELTA_HOURS) {
        warnings.push({
          entryId: curr._id,
          entryDate: curr.entryDate!,
          previousTotalTime: prev.totalTimeAtEntry!,
          currentTotalTime: curr.totalTimeAtEntry!,
          deltaHours: delta,
        });
      }
    }

    return warnings;
  },
});
