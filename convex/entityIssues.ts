import { internal } from "./_generated/api";
import { query, mutation, internalQuery, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { ConvexError, v } from "convex/values";
import { clearable, editPatch } from "./lib/clearable";
import { withLiveProject } from "./lib/tenantScope";
import { requireLogbookEnabled, requireProjectOwner, requireProjectAccess } from "./_helpers";
import { mergeOldestFirst, newest } from "./lib/listing";

const LIST_PAGE_SIZE = 200;

const sourceValidator = v.union(
  v.literal("audit_sim"),
  v.literal("paperwork_review"),
  v.literal("analysis"),
  v.literal("manual"),
  v.literal("logbook_compliance")
);
const severityValidator = v.union(
  v.literal("critical"),
  v.literal("major"),
  v.literal("minor"),
  v.literal("observation")
);
const statusValidator = v.union(
  v.literal("open"),
  v.literal("in_progress"),
  v.literal("pending_verification"),
  v.literal("closed"),
  v.literal("voided")
);
const rootCauseCategoryValidator = v.union(
  v.literal("training"),
  v.literal("procedure"),
  v.literal("equipment"),
  v.literal("human_error"),
  v.literal("process"),
  v.literal("material"),
  v.literal("management")
);

/** Generate a CAR number in the format CAR-YYYY-NNN (sequential within the project). */
async function generateCarNumber(ctx: any, projectId: string): Promise<string> {
  const year = new Date().getFullYear();
  const existing = await ctx.db
    .query("entityIssues")
    .withIndex("by_projectId", (q: any) => q.eq("projectId", projectId))
    .collect();
  const yearPrefix = `CAR-${year}-`;
  const nums = existing
    .map((i: any) => i.carNumber)
    .filter((n: string | undefined) => n && n.startsWith(yearPrefix))
    .map((n: string) => parseInt(n.slice(yearPrefix.length), 10))
    .filter((n: number) => !isNaN(n));
  const next = nums.length > 0 ? Math.max(...nums) + 1 : 1;
  return `${yearPrefix}${String(next).padStart(3, "0")}`;
}

const OPEN_CAP = 1000;

/** Every CAR still being worked. Issues saved before statuses existed have none, and are open. */
export async function openIssues(ctx: QueryCtx, projectId: Id<"projects">) {
  const lists = await Promise.all(
    (["open", "in_progress", "pending_verification", undefined] as const).map((status) =>
      ctx.db
        .query("entityIssues")
        .withIndex("by_projectId_status", (q) => q.eq("projectId", projectId).eq("status", status))
        .take(OPEN_CAP),
    ),
  );
  return mergeOldestFirst(...lists);
}

/** List entity issues for a project. Optionally filter by assessment. */
export const listByProject = query({
  args: {
    projectId: v.id("projects"),
    assessmentId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireProjectAccess(ctx, args.projectId);
    if (args.assessmentId) {
      return await newest(
        ctx.db
          .query("entityIssues")
          .withIndex("by_projectId_assessment", (q) =>
            q.eq("projectId", args.projectId).eq("assessmentId", args.assessmentId!)
          ),
        LIST_PAGE_SIZE,
      );
    }
    // Every open CAR, however old, and the latest of the rest.
    return mergeOldestFirst(
      await openIssues(ctx, args.projectId),
      await newest(
        ctx.db.query("entityIssues").withIndex("by_projectId", (q) => q.eq("projectId", args.projectId)),
        LIST_PAGE_SIZE,
      ),
    );
  },
});

/** List entity issues for a project filtered by CAR status. */
export const listByStatus = query({
  args: {
    projectId: v.id("projects"),
    status: statusValidator,
  },
  handler: async (ctx, args) => {
    await requireProjectAccess(ctx, args.projectId);
    return await newest(
      ctx.db
        .query("entityIssues")
        .withIndex("by_projectId_status", (q) =>
          q.eq("projectId", args.projectId).eq("status", args.status)
        ),
      LIST_PAGE_SIZE,
    );
  },
});

export const add = mutation({
  args: {
    projectId: v.id("projects"),
    assessmentId: v.optional(v.string()),
    source: sourceValidator,
    sourceId: v.optional(v.string()),
    severity: severityValidator,
    title: v.string(),
    description: v.string(),
    regulationRef: v.optional(v.string()),
    location: v.optional(v.string()),
    externalId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (args.source === "logbook_compliance") {
      await requireLogbookEnabled(ctx);
    }
    const userId = await requireProjectOwner(ctx, args.projectId);
    const carNumber = await generateCarNumber(ctx, args.projectId);
    await ctx.db.patch(args.projectId, { updatedAt: new Date().toISOString() });
    const issueId = await ctx.db.insert("entityIssues", {
      projectId: args.projectId,
      userId,
      assessmentId: args.assessmentId,
      source: args.source,
      sourceId: args.sourceId,
      severity: args.severity,
      title: args.title,
      description: args.description,
      regulationRef: args.regulationRef,
      location: args.location,
      createdAt: new Date().toISOString(),
      status: "open",
      carNumber,
      externalId: args.externalId?.trim() || undefined,
    });
    await ctx.scheduler.runAfter(0, internal.integrations.deliverCarWebhook, {
      issueId,
      eventType: "created",
    });
    return issueId;
  },
});

export const update = mutation({
  args: {
    issueId: v.id("entityIssues"),
    // Core fields
    severity: v.optional(severityValidator),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    regulationRef: v.optional(v.string()),
    location: v.optional(v.string()),
    // CAR lifecycle fields
    status: v.optional(statusValidator),
    owner: clearable(v.string()),
    dueDate: clearable(v.string()),
    rootCauseCategory: clearable(rootCauseCategoryValidator),
    rootCause: clearable(v.string()),
    correctiveAction: clearable(v.string()),
    preventiveAction: clearable(v.string()),
    evidenceOfClosure: clearable(v.string()),
    closedAt: v.optional(v.string()),
    verifiedBy: clearable(v.string()),
    aiRootCauseAnalysis: clearable(v.string()),
    externalId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const issue = await ctx.db.get(args.issueId);
    if (!issue) throw new ConvexError("Entity issue not found");
    await requireProjectOwner(ctx, issue.projectId);
    const prevStatus = issue.status;
    const { issueId, ...updates } = args;
    const patch = editPatch(updates);
    if (updates.externalId !== undefined) {
      patch.externalId = updates.externalId.trim() || undefined;
    }
    // Auto-set closedAt when transitioning to closed
    if (updates.status === "closed" && !issue.closedAt && !updates.closedAt) {
      patch.closedAt = new Date().toISOString();
    }
    // Reopened: the next closing gets its own date.
    if (updates.status && updates.status !== "closed" && updates.status !== "voided" && issue.closedAt) {
      patch.closedAt = undefined;
    }
    if (Object.keys(patch).length === 0) return issueId;
    await ctx.db.patch(issueId, patch);
    await ctx.db.patch(issue.projectId, { updatedAt: new Date().toISOString() });

    let eventType = "updated";
    if (updates.status !== undefined) {
      if (updates.status === "closed") {
        eventType = "closed";
      } else if (prevStatus !== updates.status) {
        eventType = "status_changed";
      }
    }
    await ctx.scheduler.runAfter(0, internal.integrations.deliverCarWebhook, {
      issueId,
      eventType,
    });
    return issueId;
  },
});

export const getForWebhook = internalQuery({
  args: { issueId: v.id("entityIssues") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.issueId);
  },
});

/** Internal-only: fetch all entity issues across all projects for pattern synthesis. No auth check — never exposed to the client. */
export const listAllInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    return await withLiveProject(ctx, await ctx.db.query("entityIssues").collect());
  },
});

export const remove = mutation({
  args: { issueId: v.id("entityIssues") },
  handler: async (ctx, args) => {
    const issue = await ctx.db.get(args.issueId);
    if (!issue) throw new ConvexError("Entity issue not found");
    await requireProjectOwner(ctx, issue.projectId);
    await ctx.db.delete(args.issueId);
    await ctx.db.patch(issue.projectId, { updatedAt: new Date().toISOString() });
  },
});
