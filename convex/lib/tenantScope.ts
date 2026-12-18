import { ConvexError } from "convex/values";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * Cross-tenant checks for SECONDARY ids.
 *
 * requireProjectAccess proves the caller may use `args.projectId`. It says
 * nothing about the other ids in the same call: an aircraft, document or
 * revision id is just a string the client sent. Any function that takes a
 * project id plus another row id must tie the two together with one of these.
 */

type Ctx = QueryCtx | MutationCtx;

/** Tables whose rows always carry the project they belong to. */
type ProjectScopedTable = {
  [T in keyof DataModel]: DataModel[T]["document"] extends { projectId: Id<"projects"> } ? T : never;
}[keyof DataModel];

/**
 * Throws unless the row exists and belongs to exactly this project. A missing
 * row and another tenant's row give the same error, so ids cannot be probed.
 * An absent optional id passes.
 */
export async function assertInProject<T extends ProjectScopedTable>(
  ctx: Ctx,
  projectId: Id<"projects">,
  id: Id<T> | null | undefined,
  label: string,
): Promise<void> {
  if (!id) return;
  const row = (await ctx.db.get(id)) as { projectId: Id<"projects"> } | null;
  if (!row || row.projectId !== projectId) {
    throw new ConvexError(`${label} does not belong to this project`);
  }
}

/** Same project, or two projects of the same company. */
export async function projectsShareTenant(
  ctx: Ctx,
  a: Id<"projects">,
  b: Id<"projects">,
): Promise<boolean> {
  if (a === b) return true;
  const [first, second] = await Promise.all([ctx.db.get(a), ctx.db.get(b)]);
  return Boolean(first?.companyId && first.companyId === second?.companyId);
}

/** For rows that carry an optional project and/or company (entity profiles and their children). */
export async function rowBelongsToProjectTenant(
  ctx: Ctx,
  projectId: Id<"projects">,
  row: { projectId?: Id<"projects">; companyId?: Id<"companies"> },
): Promise<boolean> {
  if (row.projectId && (await projectsShareTenant(ctx, projectId, row.projectId))) return true;
  if (!row.companyId) return false;
  const project = await ctx.db.get(projectId);
  return project?.companyId === row.companyId;
}

/**
 * Drops rows whose project has been deleted. Rows found by project are already
 * out of reach; use this where they are found by company or user instead,
 * because erasing them takes a while (convex/projectDeletion.ts).
 */
export async function withLiveProject<T extends { projectId: Id<"projects"> }>(ctx: Ctx, rows: T[]): Promise<T[]> {
  const ids = [...new Set(rows.map((row) => row.projectId))];
  const projects = await Promise.all(ids.map((id) => ctx.db.get(id)));
  const live = new Set(ids.filter((_, i) => projects[i]));
  return rows.filter((row) => live.has(row.projectId));
}

type StorageOwner = { projectId?: Id<"projects">; companyId?: Id<"companies"> };

/** Every row, in any tenant, that references this blob. */
async function listStorageOwners(ctx: Ctx, storageId: Id<"_storage">): Promise<StorageOwner[]> {
  const [binaries, texts, projectAgentDocs, evidence, sharedAgentDocs, sharedRefs] = await Promise.all([
    ctx.db.query("documents").withIndex("by_storageId", (q) => q.eq("storageId", storageId)).collect(),
    ctx.db
      .query("documents")
      .withIndex("by_extractedTextStorageId", (q) => q.eq("extractedTextStorageId", storageId))
      .collect(),
    ctx.db.query("projectAgentDocuments").withIndex("by_storageId", (q) => q.eq("storageId", storageId)).collect(),
    ctx.db.query("checklistItemEvidence").withIndex("by_storageId", (q) => q.eq("storageId", storageId)).collect(),
    ctx.db.query("sharedAgentDocuments").withIndex("by_storageId", (q) => q.eq("storageId", storageId)).collect(),
    ctx.db.query("sharedReferenceDocuments").withIndex("by_storageId", (q) => q.eq("storageId", storageId)).collect(),
  ]);
  const shared: Array<Doc<"sharedAgentDocuments"> | Doc<"sharedReferenceDocuments">> = [
    ...sharedAgentDocs,
    ...sharedRefs,
  ];
  return [
    ...[...binaries, ...texts, ...projectAgentDocs, ...evidence].map((r) => ({ projectId: r.projectId })),
    ...shared.map((r) => ({ companyId: r.companyId })),
  ];
}

export async function isStorageReferenced(ctx: Ctx, storageId: Id<"_storage">): Promise<boolean> {
  return (await listStorageOwners(ctx, storageId)).length > 0;
}

/**
 * Call before attaching (or deleting) a client-supplied blob id. Attaching makes
 * the blob readable and deletable through the new row, so a blob that another
 * tenant's row already references must be refused.
 */
export async function assertStorageUsableByTenant(
  ctx: Ctx,
  tenant: StorageOwner,
  storageId: Id<"_storage"> | null | undefined,
): Promise<void> {
  if (!storageId) return;
  const owners = await listStorageOwners(ctx, storageId);
  if (owners.length === 0) return;
  const companyOf = async (owner: StorageOwner) =>
    owner.companyId ?? (owner.projectId ? (await ctx.db.get(owner.projectId))?.companyId : undefined);
  const companyId = await companyOf(tenant);
  for (const owner of owners) {
    if (owner.projectId && owner.projectId === tenant.projectId) continue;
    if (companyId && (await companyOf(owner)) === companyId) continue;
    throw new ConvexError("Not authorized: file belongs to another workspace");
  }
}
