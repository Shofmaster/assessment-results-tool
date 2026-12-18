import { mutation, query } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { requireCompanyRole, requireProjectOwner, requireProjectAccess } from "./_helpers";
import {
  collectFieldTokens,
  ensureProfileForCompany,
  getProfileForProject,
  resolveProfileForProject,
} from "./lib/entityProfileHelpers";

function buildLimitedTokens(args: {
  ratingKind: string;
  articleDescription: string;
  make?: string;
  model?: string;
  partNumber?: string;
  limitations?: string;
  easaCategory?: string;
  easaRating?: string;
  authorizedFunctions?: string[];
}): string[] {
  return collectFieldTokens([
    args.ratingKind,
    args.articleDescription,
    args.make,
    args.model,
    args.partNumber,
    args.limitations,
    args.easaCategory,
    args.easaRating,
    ...(args.authorizedFunctions ?? []),
  ]);
}

export const listByProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    await requireProjectAccess(ctx, projectId);
    const profile = await getProfileForProject(ctx, projectId);
    if (!profile) return [];
    const rows = await ctx.db
      .query("entityLimitedRatings")
      .withIndex("by_entityProfileId", (q: any) => q.eq("entityProfileId", profile._id))
      .collect();
    rows.sort((a: any, b: any) =>
      String(a.articleDescription ?? "").localeCompare(String(b.articleDescription ?? "")),
    );
    return rows;
  },
});

export const listByCompany = query({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }) => {
    await requireCompanyRole(ctx, companyId, ["company_admin", "company_manager", "company_user"]);
    const profile = await ctx.db
      .query("entityProfiles")
      .withIndex("by_companyId", (q) => q.eq("companyId", companyId))
      .first();
    if (!profile) return [];
    const rows = await ctx.db
      .query("entityLimitedRatings")
      .withIndex("by_entityProfileId", (q: any) => q.eq("entityProfileId", profile._id))
      .collect();
    rows.sort((a: any, b: any) =>
      String(a.articleDescription ?? "").localeCompare(String(b.articleDescription ?? "")),
    );
    return rows;
  },
});

export const add = mutation({
  args: {
    projectId: v.optional(v.id("projects")),
    companyId: v.optional(v.id("companies")),
    authority: v.optional(v.union(v.literal("faa"), v.literal("easa"), v.literal("other"))),
    ratingKind: v.string(),
    articleDescription: v.string(),
    make: v.optional(v.string()),
    model: v.optional(v.string()),
    partNumber: v.optional(v.string()),
    authorizedFunctions: v.array(v.string()),
    easaCategory: v.optional(v.string()),
    easaRating: v.optional(v.string()),
    limitations: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    if (!args.projectId && !args.companyId) {
      throw new ConvexError("projectId or companyId is required");
    }
    let profile: any;
    if (args.projectId) {
      await requireProjectOwner(ctx, args.projectId);
      profile = await resolveProfileForProject(ctx, args.projectId);
    } else {
      const userId = await requireCompanyRole(ctx, args.companyId!, ["company_admin", "company_manager"]);
      profile = await ensureProfileForCompany(ctx, args.companyId!, userId);
    }
    const now = new Date().toISOString();
    const payload = {
      entityProfileId: profile._id,
      projectId: profile.projectId,
      companyId: profile.companyId,
      authority: args.authority ?? "faa",
      ratingKind: args.ratingKind.trim(),
      articleDescription: args.articleDescription.trim(),
      make: args.make,
      model: args.model,
      partNumber: args.partNumber,
      authorizedFunctions: args.authorizedFunctions,
      easaCategory: args.easaCategory,
      easaRating: args.easaRating,
      limitations: args.limitations,
      isActive: args.isActive ?? true,
      normalizedTokens: buildLimitedTokens({
        ratingKind: args.ratingKind,
        articleDescription: args.articleDescription,
        make: args.make,
        model: args.model,
        partNumber: args.partNumber,
        limitations: args.limitations,
        easaCategory: args.easaCategory,
        easaRating: args.easaRating,
        authorizedFunctions: args.authorizedFunctions,
      }),
      createdAt: now,
      updatedAt: now,
    };
    return await ctx.db.insert("entityLimitedRatings", payload);
  },
});

export const update = mutation({
  args: {
    projectId: v.optional(v.id("projects")),
    companyId: v.optional(v.id("companies")),
    ratingId: v.id("entityLimitedRatings"),
    authority: v.optional(v.union(v.literal("faa"), v.literal("easa"), v.literal("other"))),
    ratingKind: v.optional(v.string()),
    articleDescription: v.optional(v.string()),
    make: v.optional(v.string()),
    model: v.optional(v.string()),
    partNumber: v.optional(v.string()),
    authorizedFunctions: v.optional(v.array(v.string())),
    easaCategory: v.optional(v.string()),
    easaRating: v.optional(v.string()),
    limitations: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    if (!args.projectId && !args.companyId) {
      throw new ConvexError("projectId or companyId is required");
    }
    let profile: any;
    if (args.projectId) {
      await requireProjectOwner(ctx, args.projectId);
      profile = await resolveProfileForProject(ctx, args.projectId);
    } else {
      const userId = await requireCompanyRole(ctx, args.companyId!, ["company_admin", "company_manager"]);
      profile = await ensureProfileForCompany(ctx, args.companyId!, userId);
    }
    const row = await ctx.db.get(args.ratingId);
    if (!row) throw new ConvexError("Limited rating not found");
    if (String(row.entityProfileId) !== String(profile._id)) {
      throw new ConvexError("Limited rating does not belong to this profile");
    }
    const next = {
      authority: args.authority ?? row.authority ?? "faa",
      ratingKind: (args.ratingKind ?? row.ratingKind).trim(),
      articleDescription: (args.articleDescription ?? row.articleDescription).trim(),
      make: args.make ?? row.make,
      model: args.model ?? row.model,
      partNumber: args.partNumber ?? row.partNumber,
      authorizedFunctions: args.authorizedFunctions ?? row.authorizedFunctions ?? [],
      easaCategory: args.easaCategory ?? row.easaCategory,
      easaRating: args.easaRating ?? row.easaRating,
      limitations: args.limitations ?? row.limitations,
      isActive: args.isActive ?? row.isActive ?? true,
    };
    await ctx.db.patch(args.ratingId, {
      ...next,
      normalizedTokens: buildLimitedTokens({
        ratingKind: next.ratingKind,
        articleDescription: next.articleDescription,
        make: next.make,
        model: next.model,
        partNumber: next.partNumber,
        limitations: next.limitations,
        easaCategory: next.easaCategory,
        easaRating: next.easaRating,
        authorizedFunctions: next.authorizedFunctions,
      }),
      updatedAt: new Date().toISOString(),
    });
  },
});

export const remove = mutation({
  args: {
    projectId: v.optional(v.id("projects")),
    companyId: v.optional(v.id("companies")),
    ratingId: v.id("entityLimitedRatings"),
  },
  handler: async (ctx, { projectId, companyId, ratingId }) => {
    if (!projectId && !companyId) {
      throw new ConvexError("projectId or companyId is required");
    }
    let profile: any;
    if (projectId) {
      await requireProjectOwner(ctx, projectId);
      profile = await resolveProfileForProject(ctx, projectId);
    } else {
      const userId = await requireCompanyRole(ctx, companyId!, ["company_admin", "company_manager"]);
      profile = await ensureProfileForCompany(ctx, companyId!, userId);
    }
    const row = await ctx.db.get(ratingId);
    if (!row) return;
    if (String(row.entityProfileId) !== String(profile._id)) {
      throw new ConvexError("Limited rating does not belong to this profile");
    }
    await ctx.db.delete(ratingId);
  },
});
