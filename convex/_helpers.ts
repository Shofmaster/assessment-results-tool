import { ConvexError } from "convex/values";
import { QueryCtx, MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { hasCompanyAccess, hasCompanyRoleAccess, isPlatformPrivileged } from "./accessControl";

export async function requireAuth(ctx: QueryCtx | MutationCtx): Promise<string> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError("Not authenticated");
  return identity.subject; // Clerk userId
}

/**
 * Like requireAuth, but yields null for signed-out callers instead of throwing.
 *
 * For queries mounted in shell components that render before sign-in: those fire on
 * every visit including signed-out ones, and a throw there is not an error condition,
 * just "nobody is logged in yet". Convex sanitizes uncaught throws to "Server Error"
 * in production, so using requireAuth in that position turns a normal state into
 * console noise and a failed-function entry on every page load.
 *
 * Use requireAuth anywhere a missing identity really is a fault (mutations, admin
 * queries) -- it should stay the default.
 */
export async function optionalAuth(ctx: QueryCtx | MutationCtx): Promise<string | null> {
  const identity = await ctx.auth.getUserIdentity();
  return identity?.subject ?? null; // Clerk userId, or null when signed out
}

/**
 * Copyrighted categories that must never persist a copy (text/bytes/chunks) by default.
 * Mirror of src/constants/localReference.ts — kept in sync manually since Convex can't
 * import from the client bundle. Two sub-groups, each with its own per-company escape
 * hatch: manufacturer → allowManufacturerDocStorage; standards → allowStandardsStorage.
 */
export const MANUFACTURER_REFERENCE_CATEGORIES = [
  "maintenance_manual",
  "parts_catalog",
  "wiring_diagram",
] as const;

export const STANDARDS_REFERENCE_CATEGORIES = [
  "isbao_standard",
  "as9100_standard",
  "isbah_standard",
  "audit_criteria",
] as const;

export const LOCAL_REFERENCE_CATEGORIES = [
  ...MANUFACTURER_REFERENCE_CATEGORIES,
  ...STANDARDS_REFERENCE_CATEGORIES,
] as const;

export function isLocalReferenceCategory(category: string): boolean {
  return (LOCAL_REFERENCE_CATEGORIES as readonly string[]).includes(category);
}

export function isManufacturerReferenceCategory(category: string): boolean {
  return (MANUFACTURER_REFERENCE_CATEGORIES as readonly string[]).includes(category);
}

export function isStandardsReferenceCategory(category: string): boolean {
  return (STANDARDS_REFERENCE_CATEGORIES as readonly string[]).includes(category);
}

const MISSING_USER_PROFILE =
  "Not authorized: user profile missing in database for this sign-in. Try signing out and back in, or contact support.";

/**
 * A user counts as approved when their status is "approved" OR undefined.
 * Undefined means a grandfathered account created before manual approval existed.
 * Only "pending" and "rejected" are blocked.
 */
export function isUserApproved(
  user: { approvalStatus?: string } | null | undefined,
): boolean {
  const s = user?.approvalStatus;
  return s === undefined || s === "approved";
}

export async function requireAdmin(ctx: QueryCtx | MutationCtx): Promise<string> {
  const userId = await requireAuth(ctx);
  const user = await getCurrentUserRecord(ctx, userId);
  if (!user) {
    throw new ConvexError(MISSING_USER_PROFILE);
  }
  if (user.role !== "admin") {
    throw new ConvexError("Not authorized: admin role required");
  }
  return userId;
}

export async function requirePlatformAdmin(ctx: QueryCtx | MutationCtx): Promise<string> {
  return requireAdmin(ctx);
}

export async function requireAerogapEmployee(ctx: QueryCtx | MutationCtx): Promise<string> {
  const userId = await requireAuth(ctx);
  const user = await getCurrentUserRecord(ctx, userId);
  if (!user) {
    throw new ConvexError(MISSING_USER_PROFILE);
  }
  if (user.role !== "admin" && user.role !== "aerogap_employee") {
    throw new ConvexError("Not authorized: AeroGap employee or admin role required");
  }
  return userId;
}

/** Platform support staff (admin or AeroGap employee). Alias for requireAerogapEmployee. */
export async function requirePlatformStaff(ctx: QueryCtx | MutationCtx): Promise<string> {
  return requireAerogapEmployee(ctx);
}

/**
 * Boolean privilege check: returns true if the authenticated user is an admin or
 * AeroGap employee. Use this when you need to branch on privilege level rather than
 * hard-gate access. For hard-gating, use requireAerogapEmployee() instead.
 */
export async function checkIsAerogapPrivileged(
  ctx: QueryCtx | MutationCtx,
  userId: string
): Promise<boolean> {
  const user = await getCurrentUserRecord(ctx, userId);
  return isPlatformPrivileged(user?.role);
}

/**
 * Gate for user-owned rows (manuals, legacy projects): passes when the signed-in
 * user owns the row or is AeroGap staff. A missing row also throws "Not authorized"
 * so callers cannot probe for existence. Returns the narrowed row and the privilege
 * flag for callers that branch on it.
 */
export async function requireOwnerOrAerogapPrivileged<T extends { userId: string; projectId?: Id<"projects"> }>(
  ctx: QueryCtx | MutationCtx,
  userId: string,
  row: T | null,
): Promise<{ row: T; privileged: boolean }> {
  const privileged = await checkIsAerogapPrivileged(ctx, userId);
  // Owning a row is not enough once the project it sits in has been deleted.
  const projectGone = Boolean(row?.projectId && !(await ctx.db.get(row.projectId)));
  if (!row || projectGone || (!privileged && row.userId !== userId)) {
    throw new ConvexError("Not authorized");
  }
  return { row, privileged };
}

/**
 * Owning a manual says nothing about a revision id sent alongside it. Throws
 * unless the revision is one of this manual's own.
 */
export async function requireRevisionOfManual(
  ctx: QueryCtx | MutationCtx,
  revisionId: Id<"manualRevisions">,
  manualId: Id<"manuals">,
): Promise<void> {
  const revision = await ctx.db.get(revisionId);
  if (!revision || revision.manualId !== manualId) {
    throw new ConvexError("Revision does not belong to this manual");
  }
}

type CompanyRole = "company_admin" | "company_manager" | "company_user";

/**
 * Is this deployment a customer's own install (desktop or server) rather than
 * the hosted product? Decided by the environment the operator/installer set,
 * exactly as users.upsertFromClerk decides auto-approval.
 *
 * Gates the functions that only make sense on an install that has a hosted
 * counterpart to copy from (convex/mirror.ts): on the hosted deployment those
 * would let any user create companies, which only AeroGap staff may do there.
 */
export function isSelfHostedDeployment(): boolean {
  const mode = (process.env.DEPLOYMENT_MODE || "").trim();
  if (mode === "desktop" || mode === "server") return true;
  const authMode = (process.env.AUTH_MODE || "clerk").trim();
  return authMode === "local" || authMode === "both";
}

async function getCurrentUserRecord(ctx: QueryCtx | MutationCtx, userId: string) {
  return await ctx.db
    .query("users")
    .withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", userId))
    .first();
}

async function getCompanyMembership(
  ctx: QueryCtx | MutationCtx,
  companyId: Id<"companies">,
  userId: string
) {
  return await ctx.db
    .query("companyMemberships")
    .withIndex("by_companyId_userId", (q) => q.eq("companyId", companyId).eq("userId", userId))
    .first();
}

async function hasActiveSupportAssignment(
  ctx: QueryCtx | MutationCtx,
  companyId: Id<"companies">,
  userId: string
) {
  const assignment = await ctx.db
    .query("companySupportAssignments")
    .withIndex("by_companyId_supportUserId", (q) =>
      q.eq("companyId", companyId).eq("supportUserId", userId)
    )
    .first();
  return assignment?.isActive === true;
}

export async function requireCompanyMembership(
  ctx: QueryCtx | MutationCtx,
  companyId: Id<"companies">
): Promise<string> {
  const userId = await requireAuth(ctx);
  const user = await getCurrentUserRecord(ctx, userId);
  if (isPlatformPrivileged(user?.role)) {
    return userId;
  }
  if (!user) {
    throw new ConvexError(MISSING_USER_PROFILE);
  }

  const membership = await getCompanyMembership(ctx, companyId, userId);
  if (!membership || membership.status === "suspended") {
    throw new ConvexError("Not authorized: company membership required");
  }
  return userId;
}

export async function requireCompanyRole(
  ctx: QueryCtx | MutationCtx,
  companyId: Id<"companies">,
  allowedRoles: CompanyRole[]
): Promise<string> {
  const userId = await requireAuth(ctx);
  const user = await getCurrentUserRecord(ctx, userId);
  if (isPlatformPrivileged(user?.role)) {
    return userId;
  }
  if (!user) {
    throw new ConvexError(MISSING_USER_PROFILE);
  }

  const membership = await getCompanyMembership(ctx, companyId, userId);
  if (
    !membership ||
    !hasCompanyRoleAccess(membership.role, membership.status, allowedRoles)
  ) {
    throw new ConvexError("Not authorized: required company role for this action.");
  }
  return userId;
}

export async function requireCompanyOrDelegatedSupportAccess(
  ctx: QueryCtx | MutationCtx,
  companyId: Id<"companies">
): Promise<string> {
  const userId = await requireAuth(ctx);
  const user = await getCurrentUserRecord(ctx, userId);
  if (isPlatformPrivileged(user?.role)) {
    return userId;
  }

  const membership = await getCompanyMembership(ctx, companyId, userId);
  const assigned = await hasActiveSupportAssignment(ctx, companyId, userId);
  if (!hasCompanyAccess({
    platformRole: user?.role,
    membershipStatus: membership?.status,
    delegatedSupport: assigned,
  })) {
    if (!user && !assigned) {
      throw new ConvexError(MISSING_USER_PROFILE);
    }
    throw new ConvexError("Not authorized: company access required");
  }
  return userId;
}

export async function requireProjectOwner(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">
): Promise<string> {
  const userId = await requireAuth(ctx);
  const project = await ctx.db.get(projectId);
  if (!project) {
    throw new ConvexError("Project not found");
  }

  if (project.companyId) {
    return await requireCompanyRole(ctx, project.companyId, ["company_admin", "company_manager"]);
  }

  // Personal / legacy project (no company): owner is project.userId.
  // Also allow platform-privileged users (admin / aerogap_employee) so support staff
  // can manage customer workspaces — same rule as requireProjectAccess.
  if (project.userId === userId) {
    return userId;
  }

  const user = await getCurrentUserRecord(ctx, userId);
  if (!isPlatformPrivileged(user?.role)) {
    throw new ConvexError("Not authorized: not the project owner");
  }
  return userId;
}

/** What to call somebody on screen. */
export async function displayName(ctx: QueryCtx | MutationCtx, userId: string): Promise<string> {
  const user = await getCurrentUserRecord(ctx, userId);
  return user?.name?.trim() || user?.email || "Someone";
}

/**
 * Allows access to project data for:
 * - the owning customer user
 * - AeroGap privileged users (admin / aerogap_employee)
 */
export async function requireProjectAccess(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">
): Promise<string> {
  const userId = await requireAuth(ctx);
  const project = await ctx.db.get(projectId);
  if (!project) {
    throw new ConvexError("Project not found");
  }
  if (project.companyId) {
    return await requireCompanyOrDelegatedSupportAccess(ctx, project.companyId);
  }

  if (project.userId === userId) {
    return userId;
  }

  const user = await getCurrentUserRecord(ctx, userId);
  if (!isPlatformPrivileged(user?.role)) {
    throw new ConvexError("Not authorized: not the project owner");
  }
  return userId;
}

/** The rule of `requireProjectAccess`, for scheduled work where nobody is signed in. */
export async function userCanAccessProject(
  ctx: QueryCtx | MutationCtx,
  userId: string,
  projectId: Id<"projects">
): Promise<boolean> {
  const project = await ctx.db.get(projectId);
  if (!project) return false;
  if (!project.companyId && project.userId === userId) return true;
  const user = await getCurrentUserRecord(ctx, userId);
  if (isPlatformPrivileged(user?.role)) return true;
  if (!project.companyId) return false;
  const membership = await getCompanyMembership(ctx, project.companyId, userId);
  return hasCompanyAccess({
    platformRole: user?.role,
    membershipStatus: membership?.status,
    delegatedSupport: await hasActiveSupportAssignment(ctx, project.companyId, userId),
  });
}

/**
 * Requires that the signed-in user's Logbook entitlement is enabled.
 * Missing settings (or missing flag) are treated as disabled.
 */
export async function requireLogbookEnabled(ctx: QueryCtx | MutationCtx): Promise<void> {
  const userId = await requireAuth(ctx);
  const settings = await ctx.db
    .query("userSettings")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();

  let companyPolicyEnabled: boolean | undefined;
  if (settings?.activeProjectId) {
    const project = await ctx.db.get(settings.activeProjectId);
    if (project?.companyId) {
      const policy = await ctx.db
        .query("companyFeaturePolicies")
        .withIndex("by_companyId", (q) => q.eq("companyId", project.companyId!))
        .unique();
      companyPolicyEnabled = policy?.logbookEnabled;
    }
  }

  const effectiveLogbookEnabled =
    companyPolicyEnabled !== undefined ? companyPolicyEnabled : settings?.logbookEnabled === true;

  if (effectiveLogbookEnabled !== true) {
    throw new ConvexError("Logbook module disabled");
  }
}
