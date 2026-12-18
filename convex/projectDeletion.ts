/**
 * What happens to a project's data once the project is deleted.
 *
 * projects.remove deletes the project row, which ends everyone's access, and
 * keeps a copy of that row here. The data is held for 30 days, during which the
 * project can be restored, and is then erased. Erasing and restoring both run
 * as a chain of small transactions, because a large project is far past what
 * Convex allows in one. lib/projectDeletionPlan.ts decides which tables count.
 *
 * Held rows are still in their tables. Anything that finds rows other than
 * through a project the caller may use has to drop them with withLiveProject.
 */
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAuth, requireCompanyRole, requireOwnerOrAerogapPrivileged, requireProjectOwner } from "./_helpers";
import { peopleForSubjects } from "./lib/resolvePersonLabel";
import { isStorageReferenced } from "./lib/tenantScope";
import { PROJECT_TABLES, projectIndexOf, type ProjectTable } from "./lib/projectDeletionPlan";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The delete dialogs tell people this number. */
export const HOLD_DAYS = 30;

/** Well under Convex's 16 MiB per transaction; a document row alone can be 1 MiB. */
const MAX_BYTES_PER_BATCH = 4 * 1024 * 1024;
const ROWS_PER_BATCH = 200;
/** Each file costs several lookups to prove nothing else uses it. */
const FILE_ROWS_PER_BATCH = 40;
const CHILD_ROWS_PER_BATCH = 400;

/**
 * Actions already running when the project went (indexing, an Avianis sync) can
 * still write rows under its old id. They are limited to 10 minutes, so a
 * second pass after that finds whatever a quick restore missed.
 */
const SWEEP_DELAY_MS = 15 * 60 * 1000;
/** Longer than SWEEP_DELAY_MS, so waiting for the sweep does not look like a stall. */
const STALLED_AFTER_MS = 30 * 60 * 1000;

type AnyRow = Record<string, any> & { _id: any };

/** The plan names tables as data, so the index types cannot be checked here; the test does it. */
function projectRows(ctx: QueryCtx | MutationCtx, entry: ProjectTable, projectId: Id<"projects">): any {
  return (ctx.db.query(entry.table) as any).withIndex(projectIndexOf(entry), (q: any) =>
    q.eq("projectId", projectId),
  );
}

function rowsPerBatch(entry: ProjectTable): number {
  return entry.hasFiles || entry.children ? FILE_ROWS_PER_BATCH : ROWS_PER_BATCH;
}

/** The next batch to work on, from the first table at or after `from` that still has rows. */
async function nextBatch(ctx: MutationCtx, projectId: Id<"projects">, from: number) {
  for (let step = from; step < PROJECT_TABLES.length; step += 1) {
    const entry = PROJECT_TABLES[step];
    const first: AnyRow | null = await projectRows(ctx, entry, projectId).first();
    if (!first) continue;
    // One paginate per transaction is the limit, and one is all this needs.
    const { page } = await projectRows(ctx, entry, projectId).paginate({
      cursor: null,
      numItems: rowsPerBatch(entry),
      maximumBytesRead: MAX_BYTES_PER_BATCH,
    });
    return { step, entry, rows: (page.length > 0 ? page : [first]) as AnyRow[] };
  }
  return null;
}

/** Called by projects.remove, in the transaction that deletes the project row. */
export async function holdDeletedProject(
  ctx: MutationCtx,
  row: Doc<"projects">,
  requestedBy: string,
): Promise<void> {
  const { _id: projectId, _creationTime, ...project } = row;
  const now = Date.now();
  await ctx.db.insert("projectDeletions", {
    projectId,
    project,
    requestedBy,
    status: "held",
    rowsDeleted: 0,
    filesDeleted: 0,
    deletedAt: now,
    updatedAt: now,
  });
}

/** Call after deleting the row: a file another row still uses (a company can share one) stays. */
async function deleteFileIfUnused(ctx: MutationCtx, storageId: Id<"_storage"> | undefined): Promise<number> {
  if (!storageId || (await isStorageReferenced(ctx, storageId))) return 0;
  // Deleting a file that is already gone throws, which would end the chain.
  if (!(await ctx.db.system.get(storageId))) return 0;
  await ctx.storage.delete(storageId);
  return 1;
}

async function purgeRows(ctx: MutationCtx, entry: ProjectTable, rows: AnyRow[]) {
  let rowsDeleted = 0;
  let filesDeleted = 0;
  let childBudget = CHILD_ROWS_PER_BATCH;

  for (const row of rows) {
    if (entry.companyRowsStay && row.companyId) {
      await ctx.db.patch(row._id, { projectId: undefined } as any);
      continue;
    }
    for (const child of entry.children ?? []) {
      const childRows: AnyRow[] = await (ctx.db.query(child.table) as any)
        .withIndex(child.index, (q: any) => q.eq(child.field, row._id))
        .take(childBudget);
      for (const childRow of childRows) await ctx.db.delete(childRow._id);
      rowsDeleted += childRows.length;
      childBudget -= childRows.length;
      // There may be more: leave the parent so the next batch finds them.
      if (childBudget === 0) return { rowsDeleted, filesDeleted };
    }
    await ctx.db.delete(row._id);
    rowsDeleted += 1;
    if (entry.hasFiles) {
      filesDeleted += await deleteFileIfUnused(ctx, row.storageId);
      filesDeleted += await deleteFileIfUnused(ctx, row.extractedTextStorageId);
    }
  }
  return { rowsDeleted, filesDeleted };
}

export const eraseBatch = internalMutation({
  args: { deletionId: v.id("projectDeletions"), step: v.number() },
  handler: async (ctx, args) => {
    const deletion = await ctx.db.get(args.deletionId);
    if (deletion?.status !== "erasing") return;
    // Never erase a project that still exists, whatever the record says.
    if (await ctx.db.get(deletion.projectId)) return;

    const batch = await nextBatch(ctx, deletion.projectId, args.step);
    if (!batch) {
      // The log keeps who deleted what and when, not what the project said.
      const project = { ...deletion.project, description: undefined, mirror: undefined };
      await ctx.db.patch(deletion._id, { status: "erased", project, updatedAt: Date.now() });
      return;
    }
    const erased = await purgeRows(ctx, batch.entry, batch.rows);
    await ctx.db.patch(deletion._id, {
      rowsDeleted: deletion.rowsDeleted + erased.rowsDeleted,
      filesDeleted: deletion.filesDeleted + erased.filesDeleted,
      updatedAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.projectDeletion.eraseBatch, {
      deletionId: deletion._id,
      step: batch.step,
    });
  },
});

/** Moves one batch of rows from the old project id to the restored project. */
export const restoreBatch = internalMutation({
  args: { deletionId: v.id("projectDeletions"), step: v.number() },
  handler: async (ctx, args) => {
    const deletion = await ctx.db.get(args.deletionId);
    if (!deletion?.restoredProjectId) return;
    if (deletion.status !== "restoring" && deletion.status !== "restoreSweep") return;

    const batch = await nextBatch(ctx, deletion.projectId, args.step);
    if (batch) {
      for (const row of batch.rows) {
        await ctx.db.patch(row._id, { projectId: deletion.restoredProjectId } as any);
      }
      await ctx.db.patch(deletion._id, { updatedAt: Date.now() });
      await ctx.scheduler.runAfter(0, internal.projectDeletion.restoreBatch, {
        deletionId: deletion._id,
        step: batch.step,
      });
      return;
    }

    const swept = deletion.status === "restoreSweep";
    await ctx.db.patch(deletion._id, { status: swept ? "restored" : "restoreSweep", updatedAt: Date.now() });
    if (!swept) {
      await ctx.scheduler.runAfter(SWEEP_DELAY_MS, internal.projectDeletion.restoreBatch, {
        deletionId: deletion._id,
        step: 0,
      });
    }
  },
});

/** Cron: start erasing what has been held long enough, and pick up chains that broke off. */
export const tick = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const untouchedSince = (status: Doc<"projectDeletions">["status"], before: number) =>
      ctx.db
        .query("projectDeletions")
        .withIndex("by_status_updatedAt", (q) => q.eq("status", status).lt("updatedAt", before))
        .take(20);

    for (const deletion of await untouchedSince("held", now - HOLD_DAYS * DAY_MS)) {
      await ctx.db.patch(deletion._id, { status: "erasing", updatedAt: now });
      await ctx.scheduler.runAfter(0, internal.projectDeletion.eraseBatch, { deletionId: deletion._id, step: 0 });
    }
    // A batch that threw schedules nothing after it.
    for (const deletion of await untouchedSince("erasing", now - STALLED_AFTER_MS)) {
      await ctx.scheduler.runAfter(0, internal.projectDeletion.eraseBatch, { deletionId: deletion._id, step: 0 });
    }
    for (const status of ["restoring", "restoreSweep"] as const) {
      for (const deletion of await untouchedSince(status, now - STALLED_AFTER_MS)) {
        await ctx.scheduler.runAfter(0, internal.projectDeletion.restoreBatch, { deletionId: deletion._id, step: 0 });
      }
    }
  },
});

/** Deleted projects that can still be restored: a company's, or the caller's own personal ones. */
export const listRestorable = query({
  args: { companyId: v.optional(v.id("companies")) },
  handler: async (ctx, { companyId }) => {
    const userId = companyId
      ? await requireCompanyRole(ctx, companyId, ["company_admin", "company_manager"])
      : await requireAuth(ctx);
    const rows = companyId
      ? await ctx.db
          .query("projectDeletions")
          .withIndex("by_companyId", (q) => q.eq("project.companyId", companyId))
          .collect()
      : await ctx.db
          .query("projectDeletions")
          .withIndex("by_userId", (q) => q.eq("project.userId", userId))
          .collect();
    const held = rows.filter((row) => row.status === "held" && row.project.companyId === companyId);
    const people = await peopleForSubjects(ctx, held.map((row) => row.requestedBy));
    return held
      .sort((a, b) => b.deletedAt - a.deletedAt)
      .map((row) => ({
        deletionId: row._id,
        name: row.project.name,
        deletedAt: row.deletedAt,
        erasedAfter: row.deletedAt + HOLD_DAYS * DAY_MS,
        deletedBy: people.get(row.requestedBy)?.label ?? "Unknown user",
      }));
  },
});

/** Same permission as deleting. The project is back at once; its records follow in batches. */
export const restore = mutation({
  args: { deletionId: v.id("projectDeletions") },
  handler: async (ctx, args): Promise<Id<"projects">> => {
    const userId = await requireAuth(ctx);
    const deletion = await ctx.db.get(args.deletionId);
    if (!deletion) throw new ConvexError("Deleted project not found");
    if (deletion.project.companyId) {
      await requireCompanyRole(ctx, deletion.project.companyId, ["company_admin", "company_manager"]);
    } else {
      await requireOwnerOrAerogapPrivileged(ctx, userId, deletion.project);
    }
    if (deletion.status !== "held") throw new ConvexError("This project can no longer be restored");

    const restoredProjectId = await ctx.db.insert("projects", deletion.project);
    await ctx.db.patch(deletion._id, { status: "restoring", restoredProjectId, updatedAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.projectDeletion.restoreBatch, { deletionId: deletion._id, step: 0 });
    return restoredProjectId;
  },
});

/**
 * One page of everything that is erased once this project is deleted, so a shop
 * can keep its own copy. Start at step 0 with a null cursor and follow `next`.
 * Same permission as deleting.
 */
export const exportRecordsPage = query({
  args: { projectId: v.id("projects"), step: v.number(), cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    await requireProjectOwner(ctx, args.projectId);

    for (let step = args.step; step < PROJECT_TABLES.length; step += 1) {
      const entry = PROJECT_TABLES[step];
      if (entry.notExported) continue;
      const cursor = step === args.step ? args.cursor : null;
      if (!cursor && !(await projectRows(ctx, entry, args.projectId).first())) continue;

      const result = await projectRows(ctx, entry, args.projectId).paginate({
        cursor,
        numItems: rowsPerBatch(entry),
        maximumBytesRead: MAX_BYTES_PER_BATCH,
      });
      const rows: AnyRow[] = entry.companyRowsStay
        ? result.page.filter((row: AnyRow) => !row.companyId)
        : result.page;

      const tables: Array<{ table: string; rows: AnyRow[] }> = [{ table: entry.table, rows }];
      for (const child of entry.children ?? []) {
        const childRows: AnyRow[] = [];
        for (const row of rows) {
          childRows.push(
            ...(await (ctx.db.query(child.table) as any)
              .withIndex(child.index, (q: any) => q.eq(child.field, row._id))
              .collect()),
          );
        }
        tables.push({ table: child.table, rows: childRows });
      }

      const files: Array<{ table: string; recordId: string; name: string; url: string | null }> = [];
      if (entry.hasFiles) {
        for (const row of rows) {
          const about = { table: entry.table as string, recordId: String(row._id) };
          const name = String(row.fileName ?? row.name ?? "file");
          if (row.storageId) {
            files.push({ ...about, name, url: await ctx.storage.getUrl(row.storageId) });
          }
          if (row.extractedTextStorageId) {
            files.push({ ...about, name: `${name}.txt`, url: await ctx.storage.getUrl(row.extractedTextStorageId) });
          }
        }
      }

      const next = result.isDone ? { step: step + 1, cursor: null } : { step, cursor: result.continueCursor as string };
      return { tables, files, next: next.step < PROJECT_TABLES.length ? next : null };
    }
    return { tables: [], files: [], next: null };
  },
});
