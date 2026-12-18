import { query, mutation } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { clearable } from "./lib/clearable";
import { requireProjectAccess } from "./_helpers";
import { assertInProject } from "./lib/tenantScope";

export const listByProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    try {
      await requireProjectAccess(ctx, args.projectId);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      // Avoid UI hard-fail when a remembered project was deleted or access changed.
      if (message === "Project not found" || message === "Not authorized: not the project owner") {
        return [];
      }
      throw error;
    }
    return await ctx.db
      .query("form337Records")
      .withIndex("by_projectId", (q) => q.eq("projectId", args.projectId))
      .collect();
  },
});

export const add = mutation({
  args: {
    projectId: v.id("projects"),
    aircraftId: v.optional(v.id("aircraftAssets")),
    title: v.string(),
    status: v.optional(v.union(v.literal("draft"), v.literal("ready_for_review"))),
    formData: v.any(),
    fieldMappedOutput: v.optional(v.any()),
    narrativeDraftOutput: v.optional(v.string()),
    logbookEntryOutput: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireProjectAccess(ctx, args.projectId);
    await assertInProject(ctx, args.projectId, args.aircraftId, "Aircraft");
    const now = new Date().toISOString();
    return await ctx.db.insert("form337Records", {
      projectId: args.projectId,
      userId,
      aircraftId: args.aircraftId,
      title: args.title,
      status: args.status ?? "draft",
      formData: args.formData,
      fieldMappedOutput: args.fieldMappedOutput,
      narrativeDraftOutput: args.narrativeDraftOutput,
      logbookEntryOutput: args.logbookEntryOutput,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = mutation({
  args: {
    recordId: v.id("form337Records"),
    aircraftId: clearable(v.id("aircraftAssets")),
    title: v.optional(v.string()),
    status: v.optional(v.union(v.literal("draft"), v.literal("ready_for_review"))),
    formData: v.optional(v.any()),
    fieldMappedOutput: v.optional(v.any()),
    narrativeDraftOutput: v.optional(v.string()),
    logbookEntryOutput: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const record = await ctx.db.get(args.recordId);
    if (!record) throw new ConvexError("Form 337 record not found");
    await requireProjectAccess(ctx, record.projectId);
    if (args.aircraftId !== record.aircraftId) {
      await assertInProject(ctx, record.projectId, args.aircraftId, "Aircraft");
    }

    const patch: Record<string, any> = { updatedAt: new Date().toISOString() };
    if (args.aircraftId !== undefined) patch.aircraftId = args.aircraftId ?? undefined;
    if (args.title !== undefined) patch.title = args.title;
    if (args.status !== undefined) patch.status = args.status;
    if (args.formData !== undefined) patch.formData = args.formData;
    if (args.fieldMappedOutput !== undefined) patch.fieldMappedOutput = args.fieldMappedOutput;
    if (args.narrativeDraftOutput !== undefined) patch.narrativeDraftOutput = args.narrativeDraftOutput;
    if (args.logbookEntryOutput !== undefined) patch.logbookEntryOutput = args.logbookEntryOutput;

    await ctx.db.patch(args.recordId, patch);
  },
});

export const remove = mutation({
  args: { recordId: v.id("form337Records") },
  handler: async (ctx, args) => {
    const record = await ctx.db.get(args.recordId);
    if (!record) throw new ConvexError("Form 337 record not found");
    await requireProjectAccess(ctx, record.projectId);
    await ctx.db.delete(args.recordId);
  },
});
