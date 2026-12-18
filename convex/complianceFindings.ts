import { query, mutation } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { requireLogbookEnabled, requireProjectAccess } from "./_helpers";
import { assertInProject } from "./lib/tenantScope";

export const listByAircraft = query({
  args: {
    projectId: v.id("projects"),
    aircraftId: v.id("aircraftAssets"),
    statusFilter: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    await requireProjectAccess(ctx, args.projectId);
    const rows = args.statusFilter
      ? await ctx.db
          .query("complianceFindings")
          .withIndex("by_aircraftId_status", (q) =>
            q.eq("aircraftId", args.aircraftId).eq("status", args.statusFilter!)
          )
          .collect()
      : await ctx.db
          .query("complianceFindings")
          .withIndex("by_aircraftId", (q) => q.eq("aircraftId", args.aircraftId))
          .collect();
    // The aircraft id is client-supplied: only ever return this project's rows.
    return rows.filter((r) => r.projectId === args.projectId);
  },
});

export const listByProject = query({
  args: {
    projectId: v.id("projects"),
  },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    await requireProjectAccess(ctx, args.projectId);
    return ctx.db
      .query("complianceFindings")
      .withIndex("by_projectId", (q) => q.eq("projectId", args.projectId))
      .collect();
  },
});

export const listByEntry = query({
  args: {
    entryId: v.id("logbookEntries"),
  },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    const entry = await ctx.db.get(args.entryId);
    if (!entry) return [];
    await requireProjectAccess(ctx, entry.projectId);
    return ctx.db
      .query("complianceFindings")
      .withIndex("by_logbookEntryId", (q) => q.eq("logbookEntryId", args.entryId))
      .collect();
  },
});

export const addBatch = mutation({
  args: {
    projectId: v.id("projects"),
    findings: v.array(
      v.object({
        aircraftId: v.id("aircraftAssets"),
        logbookEntryId: v.optional(v.id("logbookEntries")),
        ruleId: v.string(),
        findingType: v.string(),
        severity: v.string(),
        title: v.string(),
        description: v.string(),
        citation: v.string(),
        evidenceSnippet: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    const userId = await requireProjectAccess(ctx, args.projectId);
    for (const aircraftId of new Set(args.findings.map((f) => f.aircraftId))) {
      await assertInProject(ctx, args.projectId, aircraftId, "Aircraft");
    }
    for (const finding of args.findings) {
      await assertInProject(ctx, args.projectId, finding.logbookEntryId, "Logbook entry");
    }
    const now = new Date().toISOString();
    const ids: string[] = [];
    for (const finding of args.findings) {
      const id = await ctx.db.insert("complianceFindings", {
        projectId: args.projectId,
        userId,
        ...finding,
        status: "open",
        createdAt: now,
        updatedAt: now,
      });
      ids.push(id);
    }
    return ids;
  },
});

export const updateStatus = mutation({
  args: {
    findingId: v.id("complianceFindings"),
    status: v.string(),
    resolutionNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    const finding = await ctx.db.get(args.findingId);
    if (!finding) throw new ConvexError("Finding not found");
    const userId = await requireProjectAccess(ctx, finding.projectId);
    const now = new Date().toISOString();
    const patch: Record<string, unknown> = {
      status: args.status,
      updatedAt: now,
    };
    if (args.status === "resolved" || args.status === "false_positive") {
      patch.resolvedAt = now;
      patch.resolvedBy = userId;
    }
    if (args.resolutionNote !== undefined) {
      patch.resolutionNote = args.resolutionNote;
    }
    await ctx.db.patch(args.findingId, patch);
    return args.findingId;
  },
});

export const convertToIssue = mutation({
  args: {
    findingId: v.id("complianceFindings"),
    issueId: v.id("entityIssues"),
  },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    const finding = await ctx.db.get(args.findingId);
    if (!finding) throw new ConvexError("Finding not found");
    await requireProjectAccess(ctx, finding.projectId);
    await assertInProject(ctx, finding.projectId, args.issueId, "Issue");
    await ctx.db.patch(args.findingId, {
      convertedToIssueId: args.issueId,
      updatedAt: new Date().toISOString(),
    });
  },
});

export const remove = mutation({
  args: { findingId: v.id("complianceFindings") },
  handler: async (ctx, args) => {
    await requireLogbookEnabled(ctx);
    const finding = await ctx.db.get(args.findingId);
    if (!finding) throw new ConvexError("Finding not found");
    await requireProjectAccess(ctx, finding.projectId);
    await ctx.db.delete(args.findingId);
  },
});
