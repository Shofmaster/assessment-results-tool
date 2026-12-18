import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.weekly(
  "regenerate audit intelligence memory",
  { dayOfWeek: "sunday", hourUTC: 3, minuteUTC: 0 },
  internal.auditIntelligenceActions.synthesizePatternsInternal
);

crons.weekly(
  "dct compliance schedule tick",
  { dayOfWeek: "monday", hourUTC: 14, minuteUTC: 0 },
  internal.dctCompliance.weeklyScheduleTick
);

crons.interval(
  "resume stalled dct traceability runs",
  { minutes: 15 },
  internal.dctTraceabilityRunner.resumeStalledTraceabilityRuns,
);

crons.daily(
  "reconcile stripe billing state",
  { hourUTC: 6, minuteUTC: 0 },
  internal.billingReconcile.reconcileAllCustomers,
);

crons.daily(
  "auto-advance overdue checklist series",
  { hourUTC: 8, minuteUTC: 0 },
  internal.checklistSeries.autoAdvanceOverdueSeries,
);

// Walks opted-in fleets (per-project daily/weekly frequency), searches new FAA
// ADs against each aircraft, and emails owners when new findings land. The
// per-project opt-in keeps recurring web_search token cost bounded.
crons.daily(
  "check faa ads for opted-in fleets",
  { hourUTC: 9, minuteUTC: 0 },
  internal.adWatchActions.runScheduledAdChecks,
);

// Only for people who turned on "Keep up to date automatically" in Settings;
// everyone else still syncs on demand.
crons.interval(
  "sync avianis fleets that opted in",
  { hours: 6 },
  internal.avianisIntegration._scheduledSyncTick,
);

// Starts erasing projects whose 30 days are up, and restarts any erase or restore that broke off.
crons.interval(
  "erase deleted projects after the hold",
  { hours: 1 },
  internal.projectDeletion.tick,
);

export default crons;
