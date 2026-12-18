import { query } from "./_generated/server";
import { v } from "convex/values";
import { requireProjectAccess } from "./_helpers";

const SCAN = 200;
const ISSUES_SHOWN = 5;
const STARTED_SHOWN = 5;
const WAITING_SHOWN = 20;
/** A day over, so every time zone gets its full 30 days. */
const PEOPLE_DAYS = 31;
const SEVERITY = ["critical", "major", "minor", "observation"];

/** What the shop's home screen shows: aircraft with open squawks, and open issues. */
export const today = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const userId = await requireProjectAccess(ctx, projectId);

    const squawks = (
      await Promise.all(
        ["open", "deferred"].map((status) =>
          ctx.db
            .query("aircraftDiscrepancies")
            .withIndex("by_projectId_status", (q) =>
              q.eq("projectId", projectId).eq("status", status),
            )
            .order("desc")
            .take(SCAN),
        ),
      )
    ).flat();

    const started = squawks.filter((s) => s.flow && !s.flow.finishedAt);
    started.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const inProgress = [];
    const waiting = [];
    for (const squawk of started) {
      const stopped = squawk.flow?.waiting?.on.trim() ? squawk.flow.waiting : null;
      if (stopped ? waiting.length === WAITING_SHOWN : inProgress.length === STARTED_SHOWN) continue;
      const plane = await ctx.db.get(squawk.aircraftId);
      if (!plane || (plane.status ?? "active") !== "active") continue;
      const row = {
        _id: squawk._id,
        tailNumber: plane.tailNumber,
        description: squawk.description.slice(0, 200),
        otherPerson:
          squawk.flow?.lastBy && squawk.flow.lastBy.userId !== userId ? squawk.flow.lastBy.name : null,
      };
      if (stopped) waiting.push({ ...row, on: stopped.on.trim(), expected: stopped.expected });
      else inProgress.push(row);
    }

    // Finished here, but a sync since then still lists it as needing work. A squawk
    // deferred here is settled once its own system calls it deferred too.
    const toClose = [];
    for (const squawk of squawks) {
      if (toClose.length === STARTED_SHOWN) break;
      const { flow } = squawk;
      if (squawk.source === "manual" || !flow?.finishedAt || squawk.updatedAt <= flow.finishedAt) continue;
      if (flow.outcome === "deferred" && squawk.status === "deferred") continue;
      const plane = await ctx.db.get(squawk.aircraftId);
      if (!plane || (plane.status ?? "active") !== "active") continue;
      toClose.push({
        _id: squawk._id,
        tailNumber: plane.tailNumber,
        description: squawk.description.slice(0, 200),
        status: squawk.status,
      });
    }

    const byAircraft = new Map<string, typeof squawks>();
    for (const squawk of squawks) {
      const rows = byAircraft.get(squawk.aircraftId) ?? [];
      rows.push(squawk);
      byAircraft.set(squawk.aircraftId, rows);
    }

    const aircraft = [];
    for (const rows of byAircraft.values()) {
      const plane = await ctx.db.get(rows[0].aircraftId);
      if (!plane || (plane.status ?? "active") !== "active") continue;
      const deferred = rows.filter((r) => r.status === "deferred");
      aircraft.push({
        aircraftId: plane._id,
        tailNumber: plane.tailNumber,
        open: rows.length - deferred.length,
        deferred: deferred.length,
        // Open squawks come first in `rows`, newest first.
        latest: rows[0].description.slice(0, 200),
        nextDeferralExpiry:
          deferred
            .map((r) => r.deferralExpiresAt)
            .filter((d): d is string => !!d)
            .sort()[0] ?? null,
      });
    }
    aircraft.sort((a, b) => b.open - a.open || a.tailNumber.localeCompare(b.tailNumber));

    const issues = (
      await Promise.all(
        // Issues saved before statuses existed have none, and are still open.
        (["open", "in_progress", "pending_verification", undefined] as const).map((status) =>
          ctx.db
            .query("entityIssues")
            .withIndex("by_projectId_status", (q) =>
              q.eq("projectId", projectId).eq("status", status),
            )
            .take(SCAN),
        ),
      )
    ).flat();
    issues.sort(
      (a, b) =>
        (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") ||
        SEVERITY.indexOf(a.severity) - SEVERITY.indexOf(b.severity),
    );

    // People whose training or authorization has lapsed, or soon will.
    const horizon = new Date(Date.now() + PEOPLE_DAYS * 86_400_000).toISOString().slice(0, 10);
    const assignments = await ctx.db
      .query("rosterAssignments")
      .withIndex("by_projectId_dueDate", (q) =>
        q.eq("projectId", projectId).gte("dueDate", "0").lte("dueDate", horizon),
      )
      .take(SCAN);
    const people = (
      await Promise.all(
        assignments.map(async (assignment) => {
          const [person, requirement] = await Promise.all([
            ctx.db.get(assignment.personId),
            ctx.db.get(assignment.requirementTypeId),
          ]);
          if (!person || !requirement) return null;
          if (person.isActive === false || requirement.isActive === false) return null;
          return {
            _id: assignment._id,
            person: person.fullName,
            requirement: requirement.name,
            dueDate: assignment.dueDate!.slice(0, 10),
          };
        }),
      )
    ).filter((row) => row !== null);

    return {
      people,
      aircraft,
      inProgress,
      waiting,
      toClose,
      issueCount: issues.length,
      issues: issues.slice(0, ISSUES_SHOWN).map((i) => ({
        _id: i._id,
        title: i.title,
        severity: i.severity,
        carNumber: i.carNumber ?? null,
        dueDate: i.dueDate ?? null,
      })),
    };
  },
});
