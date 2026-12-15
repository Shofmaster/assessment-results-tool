import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireAuth, requireOwnerOrAerogapPrivileged, requireRevisionOfManual } from "./_helpers";
import { peopleForSubjects } from "./lib/resolvePersonLabel";

// List all change log entries for a revision
export const listByRevision = query({
  args: { revisionId: v.id("manualRevisions") },
  handler: async (ctx, { revisionId }) => {
    const userId = await requireAuth(ctx);
    const revision = await ctx.db.get(revisionId);
    if (!revision) return [];
    await requireOwnerOrAerogapPrivileged(ctx, userId, await ctx.db.get(revision.manualId));
    const logs = await ctx.db
      .query("manualChangeLogs")
      .withIndex("by_revisionId", (q: any) => q.eq("revisionId", revisionId))
      .collect();
    const authorIds = logs.map((l: any) => l.authorId as string);
    const people = await peopleForSubjects(ctx, authorIds);
    return logs.map((l: any) => ({
      ...l,
      authorName: people.get(l.authorId)?.label ?? "Unknown user",
    }));
  },
});

// Add a change log entry to a revision
export const add = mutation({
  args: {
    manualId: v.id("manuals"),
    revisionId: v.id("manualRevisions"),
    section: v.string(),
    description: v.string(),
    changeType: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);
    await requireOwnerOrAerogapPrivileged(ctx, userId, await ctx.db.get(args.manualId));
    await requireRevisionOfManual(ctx, args.revisionId, args.manualId);
    return await ctx.db.insert("manualChangeLogs", {
      manualId: args.manualId,
      revisionId: args.revisionId,
      section: args.section,
      description: args.description,
      changeType: args.changeType,
      authorId: userId,
      createdAt: new Date().toISOString(),
    });
  },
});

// Remove a change log entry
export const remove = mutation({
  args: { logId: v.id("manualChangeLogs") },
  handler: async (ctx, { logId }) => {
    const userId = await requireAuth(ctx);
    const log = await ctx.db.get(logId);
    if (!log) return;
    await requireOwnerOrAerogapPrivileged(ctx, userId, await ctx.db.get(log.manualId));
    await ctx.db.delete(logId);
  },
});
