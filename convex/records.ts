import { mutation, query } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { requireProjectAccess } from "./_helpers";
import { cleanShopAppUrl } from "./lib/shopAppUrl";

/**
 * How current each aircraft's records are, and where the originals live. The
 * official copy stays in the shop's own systems; AeroGap holds a dated copy to
 * search, forecast and answer from.
 */

const MAX_LINKS = 6;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const status = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    await requireProjectAccess(ctx, projectId);
    const fleet = (
      await ctx.db
        .query("aircraftAssets")
        .withIndex("by_projectId", (q) => q.eq("projectId", projectId))
        .collect()
    ).filter((a) => (a.status ?? "active") === "active");

    return await Promise.all(
      fleet
        .sort((a, b) => a.tailNumber.localeCompare(b.tailNumber))
        .map(async (a) => {
          const items = await ctx.db
            .query("externalDueItems")
            .withIndex("by_aircraftId", (q) => q.eq("aircraftId", a._id))
            .collect();
          const due = new Map<string, { provider: string; count: number; newest: string; oldest: string }>();
          for (const item of items) {
            const seen = item.reportAsOfDate ?? item.createdAt.slice(0, 10);
            const list = due.get(item.provider);
            due.set(item.provider, {
              provider: item.provider,
              count: (list?.count ?? 0) + 1,
              newest: list && list.newest > seen ? list.newest : seen,
              oldest: list && list.oldest < seen ? list.oldest : seen,
            });
          }
          const latestWork = await ctx.db
            .query("logbookEntries")
            .withIndex("by_aircraftId_entryDate", (q) => q.eq("aircraftId", a._id))
            .order("desc")
            .first();
          const lastAdded = await ctx.db
            .query("logbookEntries")
            .withIndex("by_aircraftId", (q) => q.eq("aircraftId", a._id))
            .order("desc")
            .first();
          return {
            _id: a._id,
            tailNumber: a.tailNumber,
            makeModel: [a.make, a.model].filter(Boolean).join(" "),
            /** Avianis keeps these times current itself. */
            synced: !!a.avianisAircraftId,
            times: {
              hours: a.currentTotalTime ?? null,
              cycles: a.currentTotalCycles ?? null,
              landings: a.currentTotalLandings ?? null,
              asOf: a.currentAsOfDate?.slice(0, 10) ?? null,
            },
            due: [...due.values()].sort((x, y) => x.provider.localeCompare(y.provider)),
            logbook: lastAdded
              ? {
                  latestWork: latestWork?.entryDate ?? null,
                  addedAt: lastAdded.createdAt.slice(0, 10),
                }
              : null,
            links: a.recordLinks ?? [],
          };
        }),
    );
  },
});

/** The aircraft's times as read from the shop's own software. */
export const setTimes = mutation({
  args: {
    aircraftId: v.id("aircraftAssets"),
    hours: v.optional(v.number()),
    cycles: v.optional(v.number()),
    landings: v.optional(v.number()),
    asOf: v.string(),
  },
  handler: async (ctx, { aircraftId, asOf, ...times }) => {
    const aircraft = await ctx.db.get(aircraftId);
    if (!aircraft) throw new ConvexError("Aircraft not found");
    await requireProjectAccess(ctx, aircraft.projectId);
    if (aircraft.avianisAircraftId) {
      throw new ConvexError("Avianis keeps this aircraft's times up to date.");
    }
    // A day ahead allows for time zones.
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    if (!DAY.test(asOf) || asOf > tomorrow) throw new ConvexError("Those times have no usable date.");
    if (Object.values(times).some((n) => n !== undefined && !(n >= 0 && n < 1_000_000))) {
      throw new ConvexError("Those times do not look right.");
    }
    if (times.hours === undefined && times.cycles === undefined && times.landings === undefined) {
      throw new ConvexError("There are no times to save.");
    }
    if (aircraft.currentAsOfDate && aircraft.currentAsOfDate.slice(0, 10) > asOf) {
      throw new ConvexError("AeroGap already has newer times for this aircraft.");
    }
    const had = (total?: number, baseline?: number) => total ?? baseline;
    const firstReading =
      had(aircraft.currentTotalTime, aircraft.baselineTotalTime) === undefined &&
      had(aircraft.currentTotalCycles, aircraft.baselineTotalCycles) === undefined &&
      had(aircraft.currentTotalLandings, aircraft.baselineTotalLandings) === undefined;
    await ctx.db.patch(aircraftId, {
      ...(times.hours !== undefined ? { currentTotalTime: times.hours } : {}),
      ...(times.cycles !== undefined ? { currentTotalCycles: times.cycles } : {}),
      ...(times.landings !== undefined ? { currentTotalLandings: times.landings } : {}),
      currentAsOfDate: asOf,
      // The first reading is where later ones are measured from, to learn hours flown per day.
      ...(firstReading
        ? {
            baselineTotalTime: times.hours,
            baselineTotalCycles: times.cycles,
            baselineTotalLandings: times.landings,
            baselineAsOfDate: asOf,
          }
        : {}),
      updatedAt: new Date().toISOString(),
    });
  },
});

/** Where this aircraft's original records are kept. Addresses only, never sign-ins. */
export const setLinks = mutation({
  args: {
    aircraftId: v.id("aircraftAssets"),
    links: v.array(v.object({ name: v.string(), url: v.string() })),
  },
  handler: async (ctx, { aircraftId, links }) => {
    const aircraft = await ctx.db.get(aircraftId);
    if (!aircraft) throw new ConvexError("Aircraft not found");
    await requireProjectAccess(ctx, aircraft.projectId);
    if (links.length > MAX_LINKS) throw new ConvexError(`Keep up to ${MAX_LINKS} links for an aircraft.`);
    const recordLinks = links.map((link) => {
      const name = link.name.trim();
      const url = cleanShopAppUrl(link.url);
      if (!name || name.length > 60) throw new ConvexError("Give each link a name of up to 60 characters.");
      if (!url) throw new ConvexError(`Enter the web address for ${name}.`);
      return { name, url };
    });
    await ctx.db.patch(aircraftId, { recordLinks, updatedAt: new Date().toISOString() });
  },
});
