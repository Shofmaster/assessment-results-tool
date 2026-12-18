import { query, mutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { requireProjectAccess, requireProjectOwner } from "./_helpers";
import { cleanShopAppUrl } from "./lib/shopAppUrl";

/**
 * The software a shop opens from its home screen. One list per company, shared
 * by all its projects; a personal project keeps its own. Addresses only: each
 * system keeps its own sign-in and AeroGap never stores those passwords.
 */

const MAX_APPS = 24;

type Owner = { companyId: Id<"companies"> } | { projectId: Id<"projects"> };

async function ownerOf(ctx: QueryCtx | MutationCtx, projectId: Id<"projects">): Promise<Owner> {
  const project = await ctx.db.get(projectId);
  return project?.companyId ? { companyId: project.companyId } : { projectId };
}

async function appsOf(ctx: QueryCtx | MutationCtx, owner: Owner) {
  const apps = ctx.db.query("shopApps");
  return "companyId" in owner
    ? await apps.withIndex("by_companyId", (q) => q.eq("companyId", owner.companyId)).take(MAX_APPS)
    : await apps.withIndex("by_projectId", (q) => q.eq("projectId", owner.projectId)).take(MAX_APPS);
}

/** The app, only if it is on the list this project uses. */
async function appOnList(ctx: MutationCtx, projectId: Id<"projects">, appId: Id<"shopApps">) {
  const app = (await appsOf(ctx, await ownerOf(ctx, projectId))).find((a) => a._id === appId);
  if (!app) throw new ConvexError("That software is not on this shop's list.");
  return app;
}

function checked(args: { name: string; url: string }) {
  const name = args.name.trim();
  const url = cleanShopAppUrl(args.url);
  if (!name || name.length > 60) throw new ConvexError("Give the software a name of up to 60 characters.");
  if (!url) throw new ConvexError("Enter the web address the shop signs in at.");
  return { name, url };
}

export const list = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await requireProjectAccess(ctx, args.projectId);
    const apps = await appsOf(ctx, await ownerOf(ctx, args.projectId));
    const canManage = await requireProjectOwner(ctx, args.projectId).then(
      () => true,
      () => false,
    );
    return {
      canManage,
      apps: apps.map(({ _id, name, url, beside }) => ({ _id, name, url, beside })),
    };
  },
});

const fields = {
  projectId: v.id("projects"),
  name: v.string(),
  url: v.string(),
  beside: v.boolean(),
};

export const add = mutation({
  args: fields,
  handler: async (ctx, args) => {
    const userId = await requireProjectOwner(ctx, args.projectId);
    const owner = await ownerOf(ctx, args.projectId);
    if ((await appsOf(ctx, owner)).length >= MAX_APPS) {
      throw new ConvexError(`A shop can list up to ${MAX_APPS} programs.`);
    }
    const now = new Date().toISOString();
    return await ctx.db.insert("shopApps", {
      ...owner,
      ...checked(args),
      beside: args.beside,
      addedBy: userId,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = mutation({
  args: { ...fields, appId: v.id("shopApps") },
  handler: async (ctx, args) => {
    await requireProjectOwner(ctx, args.projectId);
    const app = await appOnList(ctx, args.projectId, args.appId);
    await ctx.db.patch(app._id, {
      ...checked(args),
      beside: args.beside,
      updatedAt: new Date().toISOString(),
    });
  },
});

export const remove = mutation({
  args: { projectId: v.id("projects"), appId: v.id("shopApps") },
  handler: async (ctx, args) => {
    await requireProjectOwner(ctx, args.projectId);
    const app = await appOnList(ctx, args.projectId, args.appId);
    await ctx.db.delete(app._id);
  },
});
