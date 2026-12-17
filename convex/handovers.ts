import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { requireProjectAccess } from "./_helpers";

/**
 * What one shift leaves for the next: the squawks it worked, as they stood, and
 * a note. A message between people, not a maintenance record.
 */

const SCAN = 200;
const PER_KIND = 25;
const MAX_NOTE = 4_000;
const RECENT = 15;
const DAY_MS = 24 * 60 * 60 * 1000;
/** After this an unread handover stops appearing on the home screen. */
const UNREAD_FOR_MS = 7 * DAY_MS;

type Line = Doc<"handovers">["lines"][number];
type Squawk = Doc<"aircraftDiscrepancies">;

const OUTCOME = { fixed: "Fixed", no_fault: "Could not duplicate", deferred: "Deferred" };

function detailOf(kind: Line["kind"], { flow }: Squawk): string {
  if (!flow || kind === "new") return "";
  if (kind === "finished") return flow.outcome ? OUTCOME[flow.outcome] : "";
  const checks = flow.checks ?? [];
  return [
    checks.length > 0 && `${checks.filter((c) => c.done).length} of ${checks.length} checks done.`,
    flow.found?.trim() && `Found: ${flow.found.trim()}`,
    flow.done?.trim() && `Done so far: ${flow.done.trim()}`,
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 400);
}

async function gather(ctx: QueryCtx | MutationCtx, projectId: Id<"projects">, since: string) {
  const from = Date.parse(since);
  if (Number.isNaN(from)) throw new Error("Invalid time");
  const squawks = () => ctx.db.query("aircraftDiscrepancies");

  const finished = await squawks()
    .withIndex("by_projectId_finishedAt", (q) =>
      q.eq("projectId", projectId).gte("flow.finishedAt", new Date(from).toISOString()),
    )
    .order("desc")
    .take(SCAN);
  const unfinished = (
    await Promise.all(
      ["open", "deferred"].map((status) =>
        squawks()
          .withIndex("by_projectId_status", (q) => q.eq("projectId", projectId).eq("status", status))
          .order("desc")
          .take(SCAN),
      ),
    )
  )
    .flat()
    .filter((s) => !s.flow?.finishedAt);
  const started = unfinished
    .filter((s) => s.flow)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const added = unfinished.filter(
    (s) => !s.flow && s.status === "open" && Date.parse(s.createdAt) >= from,
  );

  const lines: Line[] = [];
  for (const [kind, rows] of [
    ["started", started],
    ["new", added],
    ["finished", finished],
  ] as const) {
    let shown = 0;
    for (const row of rows) {
      if (shown === PER_KIND) break;
      const plane = await ctx.db.get(row.aircraftId);
      if (!plane) continue;
      shown += 1;
      lines.push({
        squawkId: row._id,
        kind,
        tailNumber: plane.tailNumber,
        text: row.description.slice(0, 200),
        detail: detailOf(kind, row),
      });
    }
  }
  return lines;
}

/** The squawks a handover written now would list. */
export const draft = query({
  args: { projectId: v.id("projects"), since: v.string() },
  handler: async (ctx, { projectId, since }) => {
    await requireProjectAccess(ctx, projectId);
    return await gather(ctx, projectId, since);
  },
});

export const add = mutation({
  args: {
    projectId: v.id("projects"),
    since: v.string(),
    note: v.string(),
    leaveOut: v.array(v.id("aircraftDiscrepancies")),
  },
  handler: async (ctx, { projectId, since, note, leaveOut }) => {
    const userId = await requireProjectAccess(ctx, projectId);
    const text = note.trim();
    if (text.length > MAX_NOTE) throw new Error(`Keep the note under ${MAX_NOTE} characters.`);
    const lines = (await gather(ctx, projectId, since)).filter(
      (line) => !leaveOut.includes(line.squawkId),
    );
    if (!text && lines.length === 0) throw new Error("Write a note first.");
    return await ctx.db.insert("handovers", {
      projectId,
      userId,
      author: await nameOf(ctx, userId),
      note: text,
      lines,
      createdAt: new Date().toISOString(),
      readBy: [],
    });
  },
});

async function nameOf(ctx: QueryCtx | MutationCtx, userId: string) {
  const user = await ctx.db
    .query("users")
    .withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", userId))
    .first();
  return user?.name?.trim() || user?.email || "Someone";
}

const forReader = (row: Doc<"handovers">, userId: string) => ({
  _id: row._id,
  author: row.author,
  note: row.note,
  lines: row.lines,
  createdAt: row.createdAt,
  mine: row.userId === userId,
  read: row.readBy.some((r) => r.userId === userId),
  readBy: row.readBy.map((r) => r.name),
});

export const list = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const userId = await requireProjectAccess(ctx, projectId);
    const rows = await ctx.db
      .query("handovers")
      .withIndex("by_projectId", (q) => q.eq("projectId", projectId))
      .order("desc")
      .take(RECENT);
    return rows.map((row) => forReader(row, userId));
  },
});

/** Left by somebody else this past week, and not yet marked read by this person. */
export const unread = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const userId = await requireProjectAccess(ctx, projectId);
    const rows = await ctx.db
      .query("handovers")
      .withIndex("by_projectId", (q) => q.eq("projectId", projectId))
      .order("desc")
      .take(RECENT);
    return rows
      .filter((row) => Date.now() - Date.parse(row.createdAt) < UNREAD_FOR_MS)
      .map((row) => forReader(row, userId))
      .filter((row) => !row.mine && !row.read);
  },
});

async function load(ctx: MutationCtx, id: Id<"handovers">) {
  const row = await ctx.db.get(id);
  if (!row) throw new Error("That handover is no longer there.");
  return { row, userId: await requireProjectAccess(ctx, row.projectId) };
}

export const markRead = mutation({
  args: { handoverId: v.id("handovers") },
  handler: async (ctx, { handoverId }) => {
    const { row, userId } = await load(ctx, handoverId);
    if (row.userId === userId || row.readBy.some((r) => r.userId === userId)) return;
    const reader = { userId, name: await nameOf(ctx, userId), at: new Date().toISOString() };
    await ctx.db.patch(handoverId, { readBy: [...row.readBy, reader] });
  },
});

export const remove = mutation({
  args: { handoverId: v.id("handovers") },
  handler: async (ctx, { handoverId }) => {
    const { row, userId } = await load(ctx, handoverId);
    if (row.userId !== userId) throw new Error("Only the person who wrote a handover can delete it.");
    await ctx.db.delete(handoverId);
  },
});
