import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import * as aircraftAssets from "../aircraftAssets";
import * as entityIssues from "../entityIssues";
import * as qualityDashboard from "../qualityDashboard";
import * as aircraftComponents from "../aircraftComponents";
import * as aircraftModifications from "../aircraftModifications";
import * as auditChecklists from "../auditChecklists";
import * as certificateProfiles from "../certificateProfiles";
import * as complianceFindings from "../complianceFindings";
import * as dctTraceabilityRunner from "../dctTraceabilityRunner";
import * as documentChunks from "../documentChunks";
import * as documents from "../documents";
import * as externalDueItems from "../externalDueItems";
import * as fileActions from "../fileActions";
import * as form337Records from "../form337Records";
import { filterValidSelectedIds } from "../lib/dctSelectedIds";
import * as dueForecast from "../dueForecast";
import * as logbookDraftEntries from "../logbookDraftEntries";
import * as logbookEntries from "../logbookEntries";
import * as manualChangeLogs from "../manualChangeLogs";
import * as manualSections from "../manualSections";
import * as manuals from "../manuals";
import * as entityProfiles from "../entityProfiles";
import * as globalSearch from "../globalSearch";
import * as handovers from "../handovers";
import * as projectAgentDocuments from "../projectAgentDocuments";
import * as records from "../records";
import * as sharedReferenceDocuments from "../sharedReferenceDocuments";
import * as shopApps from "../shopApps";
import * as projectBundleOps from "../lib/projectBundleOps";
import * as shopHome from "../shopHome";
import * as squawkFlow from "../squawkFlow";
import * as userSettings from "../userSettings";
import * as technicalPublications from "../technicalPublications";

/**
 * Two customers on one deployment. "rival" is a full admin of their own company
 * and has learned ids that belong to "victim". Every call below passes the
 * rival's OWN project (so requireProjectAccess succeeds) next to a victim id.
 */

type Row = Record<string, any> & { _id: string };

/** Just enough of ctx.db for these handlers: equality indexes over in-memory tables. */
function makeCtx(subject: string | null, tables: Record<string, Row[]>) {
  let nextId = 0;
  const find = (id: string) =>
    Object.values(tables)
      .flat()
      .find((row) => row._id === id) ?? null;
  const read = (rows: Row[]): any => ({
    order: (direction?: string) => read(direction === "desc" ? [...rows].reverse() : rows),
    collect: async () => rows,
    first: async () => rows[0] ?? null,
    unique: async () => rows[0] ?? null,
    take: async (n: number) => rows.slice(0, n),
  });
  return {
    auth: { getUserIdentity: async () => (subject ? { subject } : null) },
    storage: { delete: vi.fn(async () => undefined), getUrl: vi.fn(async () => null) },
    scheduler: { runAfter: vi.fn(async () => undefined) },
    db: {
      get: async (id: string) => find(id),
      insert: async (table: string, value: Record<string, any>) => {
        const _id = `${table}:new${(nextId += 1)}`;
        (tables[table] ??= []).push({ _id, ...value });
        return _id;
      },
      patch: async (id: string, value: Record<string, any>) => {
        Object.assign(find(id)!, value);
      },
      replace: async (id: string, value: Record<string, any>) => {
        const row = find(id)!;
        for (const key of Object.keys(row)) if (key !== "_id") delete row[key];
        Object.assign(row, value);
      },
      delete: async (id: string) => {
        for (const rows of Object.values(tables)) {
          const at = rows.findIndex((row) => row._id === id);
          if (at >= 0) rows.splice(at, 1);
        }
      },
      query: (table: string) => ({
        ...read(tables[table] ?? []),
        withIndex: (_index: string, build?: (q: any) => unknown) => {
          const filters: Array<[string, unknown]> = [];
          const floors: Array<[string, string]> = [];
          const ceilings: Array<[string, string]> = [];
          const q = {
            eq: (field: string, value: unknown) => {
              filters.push([field, value]);
              return q;
            },
            gte: (field: string, value: string) => {
              floors.push([field, value]);
              return q;
            },
            lte: (field: string, value: string) => {
              ceilings.push([field, value]);
              return q;
            },
          };
          build?.(q);
          const at = (row: Row, path: string) => path.split(".").reduce<any>((o, key) => o?.[key], row);
          return read(
            (tables[table] ?? []).filter(
              (row) =>
                filters.every(([f, value]) => at(row, f) === value) &&
                floors.every(([f, value]) => at(row, f) >= value) &&
                ceilings.every(([f, value]) => at(row, f) <= value),
            ),
          );
        },
        // Finds every row the filters allow; ranking by words is Convex's job.
        withSearchIndex: (_index: string, build: (q: any) => unknown) => {
          const filters: Array<[string, unknown]> = [];
          const q = {
            search: () => q,
            eq: (field: string, value: unknown) => {
              filters.push([field, value]);
              return q;
            },
          };
          build(q);
          return read((tables[table] ?? []).filter((row) => filters.every(([f, value]) => row[f] === value)));
        },
      }),
    },
  };
}

const run = (fn: unknown, ctx: unknown, args: Record<string, unknown>): Promise<any> =>
  (fn as { _handler: (ctx: unknown, args: unknown) => Promise<any> })._handler(ctx, args);

let tables: Record<string, Row[]>;
let rival: ReturnType<typeof makeCtx>;
let victim: ReturnType<typeof makeCtx>;

beforeEach(() => {
  const tenant = (t: string) => ({
    companies: { _id: `co:${t}`, isActive: true },
    companyMemberships: { _id: `mem:${t}`, companyId: `co:${t}`, userId: t, role: "company_admin", status: "active" },
    userSettings: { _id: `set:${t}`, userId: t, logbookEnabled: true },
    users: { _id: `user:${t}`, clerkUserId: t, role: "user", approvalStatus: "approved" },
    projects: { _id: `proj:${t}`, companyId: `co:${t}`, userId: t },
    aircraftAssets: { _id: `ac:${t}`, projectId: `proj:${t}`, tailNumber: t },
    logbookEntries: { _id: `log:${t}`, projectId: `proj:${t}`, aircraftId: `ac:${t}`, rawText: `${t} entry`, createdAt: "2026-01-01T00:00:00Z" },
    aircraftComponents: { _id: `comp:${t}`, projectId: `proj:${t}`, aircraftId: `ac:${t}`, status: "installed" },
    aircraftModifications: { _id: `mod:${t}`, projectId: `proj:${t}`, aircraftId: `ac:${t}` },
    complianceFindings: { _id: `find:${t}`, projectId: `proj:${t}`, aircraftId: `ac:${t}`, status: "open" },
    form337Records: { _id: `f337:${t}`, projectId: `proj:${t}`, aircraftId: `ac:${t}` },
    entityIssues: { _id: `car:${t}`, projectId: `proj:${t}` },
    auditChecklistItems: { _id: `item:${t}`, projectId: `proj:${t}`, checklistRunId: `run:${t}` },
    documents: {
      _id: `doc:${t}`,
      projectId: `proj:${t}`,
      name: t,
      category: "entity",
      storageId: `blob:${t}`,
      extractedTextStorageId: `textblob:${t}`,
    },
    manuals: { _id: `man:${t}`, projectId: `proj:${t}`, userId: t, status: "draft" },
    manualRevisions: { _id: `rev:${t}`, manualId: `man:${t}`, status: "draft" },
    manualSections: {
      _id: `sec:${t}`,
      projectId: `proj:${t}`,
      manualType: "rsm",
      status: "approved",
      generatedContent: `${t} procedure`,
    },
    certificateProfiles: { _id: `cert:${t}`, companyId: `co:${t}`, entityProfileId: `prof:${t}`, status: "active" },
    entityClassRatings: { _id: `rating:${t}`, companyId: `co:${t}`, entityProfileId: `prof:${t}` },
    dctComparisons: { _id: `cmp:${t}`, projectId: `proj:${t}`, questionId: `q:${t}` },
    dctQuestions: { _id: `q:${t}`, projectId: `proj:${t}`, dctDocumentId: `dct:${t}`, text: `${t} question` },
    dctToolDocuments: { _id: `dct:${t}`, projectId: `proj:${t}`, fileName: `${t}.xml` },
  });
  tables = {};
  for (const t of ["victim", "rival"]) {
    for (const [table, row] of Object.entries(tenant(t))) (tables[table] ??= []).push(row);
  }
  // A second project of the rival's company: sharing inside a company must keep working.
  tables.projects.push({ _id: "proj:rival2", companyId: "co:rival", userId: "rival" });
  tables.documents.push({ _id: "doc:rival2", projectId: "proj:rival2", name: "rival2", category: "entity" });
  tables.manualSections.push({
    _id: "sec:rival2",
    projectId: "proj:rival2",
    manualType: "rsm",
    status: "approved",
    generatedContent: "rival2 procedure",
  });
  rival = makeCtx("rival", tables);
  victim = makeCtx("victim", tables);
});

const snapshot = () => JSON.stringify(tables);
const ids = (rows: Row[]) => rows.map((r) => r._id);

/** The call must be refused AND leave every table untouched. */
async function expectRefused(fn: unknown, args: Record<string, unknown>, message: RegExp) {
  const before = snapshot();
  await expect(run(fn, rival, args)).rejects.toThrow(message);
  expect(snapshot()).toBe(before);
  expect(rival.storage.delete).not.toHaveBeenCalled();
}

describe("the shop's home screen", () => {
  const app = { projectId: "proj:rival", name: "MyCMP", url: "cmp.example.com", beside: true };
  const list = (ctx: unknown, projectId: string) => run(shopApps.list, ctx, { projectId });

  it("shares one software list across a company's projects and nobody else's", async () => {
    await run(shopApps.add, rival, app);
    const { apps, canManage } = await list(rival, "proj:rival2");
    expect(apps).toMatchObject([{ name: "MyCMP", url: "https://cmp.example.com/", beside: true }]);
    expect(canManage).toBe(true);
    expect((await list(victim, "proj:victim")).apps).toEqual([]);
    await expect(list(victim, "proj:rival")).rejects.toThrow(/authorized/i);
  });

  it("refuses changes to another company's software, even through an own project", async () => {
    const appId = await run(shopApps.add, victim, { ...app, projectId: "proj:victim" });
    await expectRefused(shopApps.add, { ...app, projectId: "proj:victim" }, /authorized/i);
    await expectRefused(shopApps.update, { ...app, appId }, /not on this shop/);
    await expectRefused(shopApps.remove, { projectId: "proj:rival", appId }, /not on this shop/);
  });

  it("lets a mechanic open the list but not change it", async () => {
    tables.companyMemberships.find((m) => m.userId === "rival")!.role = "company_user";
    expect((await list(rival, "proj:rival")).canManage).toBe(false);
    await expectRefused(shopApps.add, app, /company role/);
  });

  it("refuses an address that would run as a script", async () => {
    await expectRefused(shopApps.add, { ...app, url: "javascript:alert(1)" }, /web address/);
  });

  it("shows open squawks by aircraft and leaves out finished ones", async () => {
    const squawk = (id: string, status: string, more = {}) => ({
      _id: id, projectId: "proj:rival", aircraftId: "ac:rival", status, description: id, ...more,
    });
    tables.aircraftDiscrepancies = [
      squawk("leak", "open"),
      squawk("light", "deferred", { deferralExpiresAt: "2027-01-05" }),
      squawk("seat", "deferred", { deferralExpiresAt: "2026-12-20" }),
      squawk("done", "closed"),
    ];
    const day = await run(shopHome.today, rival, { projectId: "proj:rival" });
    expect(day.aircraft).toEqual([
      { aircraftId: "ac:rival", tailNumber: "rival", open: 1, deferred: 2, latest: "leak", nextDeferralExpiry: "2026-12-20" },
    ]);
    tables.aircraftDiscrepancies[0].flow = { startedAt: "2026-12-16" };
    tables.aircraftDiscrepancies[0].updatedAt = "2026-12-16";
    const home = () => run(shopHome.today, rival, { projectId: "proj:rival" });
    expect((await home()).inProgress).toMatchObject([{ _id: "leak" }]);
    await run(squawkFlow.save, rival, { discrepancyId: "leak", changes: { waiting: { on: "O-ring", expected: "2026-12-20" } } });
    expect(await home()).toMatchObject({ inProgress: [], waiting: [{ _id: "leak", on: "O-ring", expected: "2026-12-20" }] });
    await run(squawkFlow.save, rival, { discrepancyId: "leak", changes: { waiting: null } });
    expect(await home()).toMatchObject({ inProgress: [{ _id: "leak" }], waiting: [] });
    // The fixture's issue has no status: saved before statuses existed, so still open.
    expect(day.issueCount).toBe(1);
    await expect(run(shopHome.today, rival, { projectId: "proj:victim" })).rejects.toThrow(/authorized/i);
  });
});

describe("shift handovers", () => {
  const since = "2026-12-17T06:00:00.000Z";
  const base = { projectId: "proj:rival", aircraftId: "ac:rival", source: "manual", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: since };
  const left = { projectId: "proj:rival", since, note: "O-rings land at 9.", leaveOut: [] as string[] };
  const unread = (ctx: unknown) => run(handovers.unread, ctx, { projectId: "proj:rival" });
  let mate: ReturnType<typeof makeCtx>;

  beforeEach(() => {
    tables.companyMemberships.push({ _id: "mem:mate", companyId: "co:rival", userId: "mate", role: "company_user", status: "active" });
    tables.users.push({ _id: "user:mate", clerkUserId: "mate", name: "Mate", role: "user", approvalStatus: "approved" });
    mate = makeCtx("mate", tables);
    tables.aircraftDiscrepancies = [
      { ...base, _id: "leak", status: "open", description: "HYD leak", flow: { startedAt: since, checks: [{ done: true }, { done: false }], found: "B-nut loose" } },
      { ...base, _id: "seat", status: "resolved", description: "Seat", flow: { startedAt: since, outcome: "fixed", finishedAt: "2026-12-17T15:00:00.000Z" } },
      { ...base, _id: "lastWeek", status: "resolved", description: "Light", flow: { startedAt: since, outcome: "fixed", finishedAt: "2026-12-10T15:00:00.000Z" } },
      { ...base, _id: "fresh", status: "open", description: "Tyre worn", createdAt: "2026-12-17T14:00:00.000Z" },
      { ...base, _id: "old", status: "open", description: "Paint chip" },
      { ...base, _id: "theirs", projectId: "proj:victim", aircraftId: "ac:victim", status: "open", description: "Secret", flow: { startedAt: since } },
    ];
  });

  it("lists this shift's work and leaves out the rest", async () => {
    const lines = await run(handovers.draft, rival, { projectId: "proj:rival", since });
    expect(lines.map((l: Row) => [l.kind, l.squawkId, l.detail])).toEqual([
      ["started", "leak", "1 of 2 checks done. Found: B-nut loose"],
      ["new", "fresh", ""],
      ["finished", "seat", "Fixed"],
    ]);
  });

  it("reaches a workmate until they read it, and nobody outside the shop", async () => {
    const id = await run(handovers.add, rival, { ...left, leaveOut: ["fresh"] });
    expect(await unread(rival)).toEqual([]);
    const [got] = await unread(mate);
    expect(got).toMatchObject({ note: "O-rings land at 9.", mine: false });
    expect(got.lines.map((l: Row) => l.squawkId)).toEqual(["leak", "seat"]);
    await run(handovers.markRead, mate, { handoverId: id });
    await run(handovers.markRead, mate, { handoverId: id });
    expect(await unread(mate)).toEqual([]);
    expect((await run(handovers.list, rival, { projectId: "proj:rival" }))[0].readBy).toEqual(["Mate"]);

    for (const fn of [handovers.list, handovers.unread]) {
      await expect(run(fn, victim, { projectId: "proj:rival" })).rejects.toThrow(/authorized/i);
    }
    await expect(run(handovers.markRead, victim, { handoverId: id })).rejects.toThrow(/authorized/i);
    await expect(run(handovers.remove, mate, { handoverId: id })).rejects.toThrow(/Only the person/);
    await run(handovers.remove, rival, { handoverId: id });
    expect(tables.handovers).toEqual([]);
  });

  it("needs a note or a squawk, and access to the shop", async () => {
    await expectRefused(handovers.add, { ...left, note: " ", leaveOut: ["leak", "seat", "fresh"] }, /Write a note/);
    await expectRefused(handovers.add, { ...left, projectId: "proj:victim" }, /authorized/i);
    await expectRefused(handovers.draft, { projectId: "proj:victim", since }, /authorized/i);
  });
});

describe("search", () => {
  it("finds an aircraft by tail number however it is typed", async () => {
    tables.aircraftAssets.push({ _id: "ac:g", projectId: "proj:rival", tailNumber: "N650GA", make: "Gulfstream" });
    const { results } = await run(globalSearch.search, rival, { projectId: "proj:rival", query: "n-650" });
    expect(results[0]).toMatchObject({ type: "aircraft", title: "N650GA", href: "/fleet?tail=ac:g" });
  });
});

describe("guided squawks", () => {
  const writeUp = { discrepancy: "Leak", correctiveAction: "Replaced o-ring.", missing: [], basis: "" };
  const day = { logbookDraft: false, today: "2026-12-17" };
  const at = (id: string) => tables.aircraftDiscrepancies.find((d) => d._id === id)!;
  const save = (discrepancyId: string, changes: object) =>
    run(squawkFlow.save, rival, { discrepancyId, changes });

  beforeEach(() => {
    const row = (t: string, more = {}) => ({
      _id: `sq:${t}`, projectId: `proj:${t}`, aircraftId: `ac:${t}`, source: "manual", status: "open",
      description: "Leak", updatedAt: "2026-12-16", ...more,
    });
    tables.aircraftDiscrepancies = [
      row("rival"),
      row("victim"),
      { ...row("rival", { source: "avianis" }), _id: "sq:synced" },
    ];
  });

  it.each([
    ["get", squawkFlow.get, {}],
    ["past", squawkFlow.past, {}],
    ["save", squawkFlow.save, { changes: { done: "x" } }],
    ["finish", squawkFlow.finish, day],
    ["reopen", squawkFlow.reopen, {}],
  ])("%s refuses another company's squawk", async (_name, fn, extra) => {
    await expectRefused(fn, { discrepancyId: "sq:victim", ...extra }, /authorized|member/i);
  });

  it("offers fixes from other aircraft of the same model only, and only in the shop", async () => {
    const fixed = (_id: string, projectId: string, aircraftId: string, outcome = "fixed") => ({
      _id, projectId, aircraftId, description: "Leak", status: "resolved",
      flow: { startedAt: "2026-11-01", finishedAt: "2026-11-02T10:00:00Z", outcome, writeUp },
    });
    const plane = (_id: string, projectId: string, model: string) => ({ _id, projectId, tailNumber: _id, make: "Cessna", model });
    tables.aircraftAssets.find((a) => a._id === "ac:rival")!.make = "Cessna";
    tables.aircraftAssets.find((a) => a._id === "ac:rival")!.model = "560";
    tables.aircraftAssets.push(
      plane("ac:sister", "proj:rival", "560"),
      plane("ac:unlike", "proj:rival", "172"),
      plane("ac:theirs", "proj:victim", "560"),
    );
    tables.aircraftDiscrepancies.push(
      fixed("sq:sister", "proj:rival", "ac:sister"),
      fixed("sq:nofault", "proj:rival", "ac:sister", "no_fault"),
      fixed("sq:unlike", "proj:rival", "ac:unlike"),
      fixed("sq:theirs", "proj:victim", "ac:theirs"),
    );
    const past = await run(squawkFlow.past, rival, { discrepancyId: "sq:rival" });
    expect(past.filter((p: Row) => p.otherAircraft)).toMatchObject([
      { id: "sq:sister", otherAircraft: "ac:sister", date: "2026-11-02", fix: "Replaced o-ring." },
    ]);
    expect(past.some((p: Row) => p.id === "sq:theirs")).toBe(false);
  });

  it("lists no squawks for another company's aircraft", async () => {
    expect(await run(squawkFlow.listOpen, rival, { projectId: "proj:rival", aircraftId: "ac:victim" })).toEqual([]);
  });

  it("keeps fields saved from another window", async () => {
    await save("sq:rival", { found: "Cut o-ring" });
    await save("sq:rival", { done: "Replaced it" });
    expect(at("sq:rival").flow).toMatchObject({ found: "Cut o-ring", done: "Replaced it" });
    const { inProgress } = await run(shopHome.today, rival, { projectId: "proj:rival" });
    expect(inProgress).toEqual([
      { _id: "sq:rival", tailNumber: "rival", description: "Leak", otherPerson: null },
    ]);
  });

  it("says who last worked it, to everybody else", async () => {
    await save("sq:rival", { found: "Cut o-ring" });
    const seen = async () => (await run(squawkFlow.get, rival, { discrepancyId: "sq:rival" }))?.otherPerson;
    expect(await seen()).toBeNull();
    at("sq:rival").flow.lastBy = { userId: "u:other", name: "Pat", at: "2026-12-16T22:00:00Z" };
    expect(await seen()).toMatchObject({ name: "Pat" });
    const { inProgress } = await run(shopHome.today, rival, { projectId: "proj:rival" });
    expect(inProgress[0].otherPerson).toBe("Pat");
    // Taking it over makes it yours.
    await save("sq:rival", { done: "Replaced it" });
    expect(await seen()).toBeNull();
  });

  it("will not finish without a write-up, an outcome and a deferral's authority", async () => {
    const finish = () => run(squawkFlow.finish, rival, { discrepancyId: "sq:rival", ...day });
    await expect(finish()).rejects.toThrow(/Write it up first/);
    await save("sq:rival", { writeUp });
    await expect(finish()).rejects.toThrow(/how it ended/);
    await save("sq:rival", { outcome: "deferred", deferral: { item: " ", category: "", expires: "" } });
    await expect(finish()).rejects.toThrow(/authority/);
    await save("sq:rival", { deferral: { item: "32-41-01", category: "C", expires: "" } });
    await expect(finish()).rejects.toThrow(/expires/);
    await save("sq:rival", { deferral: { item: "32-41-01", category: "C", expires: "2026-12-27" } });
    await finish();
    expect(at("sq:rival")).toMatchObject({ status: "deferred", melItem: "32-41-01", deferralExpiresAt: "2026-12-27" });
  });

  it("defers with no expiry date only when the mechanic says so", async () => {
    await save("sq:rival", {
      writeUp,
      outcome: "deferred",
      deferral: { item: "NEF 25-01", category: "", expires: "", noExpiry: true },
    });
    await run(squawkFlow.finish, rival, { discrepancyId: "sq:rival", ...day });
    expect(at("sq:rival")).toMatchObject({ status: "deferred", melItem: "NEF 25-01" });
    expect(at("sq:rival").deferralExpiresAt).toBeFalsy();
  });

  it("locks a finished squawk until it is reopened, and puts its status back", async () => {
    await save("sq:rival", { writeUp, outcome: "fixed" });
    await run(squawkFlow.finish, rival, { discrepancyId: "sq:rival", ...day });
    expect(at("sq:rival").status).toBe("resolved");
    await expect(save("sq:rival", { done: "x" })).rejects.toThrow(/Reopen/);
    await run(squawkFlow.reopen, rival, { discrepancyId: "sq:rival" });
    expect(at("sq:rival").status).toBe("open");
    expect(at("sq:rival").flow.finishedAt).toBeUndefined();
  });

  it("leaves a synced squawk's status to the system it came from", async () => {
    await save("sq:synced", { writeUp, outcome: "fixed" });
    await run(squawkFlow.finish, rival, { discrepancyId: "sq:synced", ...day });
    expect(at("sq:synced").status).toBe("open");
    const open = await run(squawkFlow.listOpen, rival, { projectId: "proj:rival", aircraftId: "ac:rival" });
    expect(ids(open)).toEqual(["sq:rival"]);
  });

  it("drafts one logbook entry that claims no return to service, however often it is finished", async () => {
    await save("sq:rival", { writeUp, outcome: "fixed" });
    const args = { discrepancyId: "sq:rival", ...day, logbookDraft: true };
    await run(squawkFlow.finish, rival, args);
    await run(squawkFlow.reopen, rival, { discrepancyId: "sq:rival" });
    await run(squawkFlow.finish, rival, args);
    const drafts = tables.logbookDraftEntries.filter((d) => d.sourceDiscrepancyId === "sq:rival");
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ workPerformed: "Replaced o-ring.", hasReturnToService: false, userVerified: false });
    expect(drafts[0].returnToServiceStatement).toBeUndefined();
  });
});

describe("manual sections", () => {
  const list = manualSections.listApprovedByTypeAndSection;

  it("returns approved sections of the caller's company only", async () => {
    const rows = await run(list, rival, { projectId: "proj:rival", manualType: "rsm" });
    expect(ids(rows)).toEqual(["sec:rival", "sec:rival2"]);
  });

  it("refuses another company's project", async () => {
    await expectRefused(list, { projectId: "proj:victim", manualType: "rsm" }, /authorized|member/i);
  });

  it("returns nothing to an old client that sends no project", async () => {
    await expect(run(list, rival, { manualType: "rsm" })).resolves.toEqual([]);
  });
});

describe("manuals", () => {
  it("cannot be created in another company's project", async () => {
    await expectRefused(
      manuals.create,
      { projectId: "proj:victim", manualType: "rsm", title: "Planted" },
      /authorized|member/i,
    );
  });

  it("cannot resolve a revision of someone else's manual through an own manual", async () => {
    await expectRefused(
      manuals.resolveRevision,
      { manualId: "man:rival", revisionId: "rev:victim", resolution: "customer_approved" },
      /Revision does not belong/,
    );
  });

  it("cannot log changes against someone else's revision", async () => {
    await expectRefused(
      manualChangeLogs.add,
      { manualId: "man:rival", revisionId: "rev:victim", section: "1", description: "x", changeType: "edit" },
      /Revision does not belong/,
    );
  });

  it("still lets an owner create a manual and resolve its revision", async () => {
    const manualId = await run(manuals.create, rival, { projectId: "proj:rival", manualType: "rsm", title: "Mine" });
    expect(manualId).toBeTruthy();
    await run(manuals.resolveRevision, rival, {
      manualId: "man:rival",
      revisionId: "rev:rival",
      resolution: "customer_approved",
    });
    expect(tables.manualRevisions.find((r) => r._id === "rev:rival")?.status).toBe("customer_approved");
  });
});

describe("aircraft records", () => {
  const readers: Array<[string, unknown, Record<string, unknown>, string]> = [
    ["logbookEntries.listByAircraft", logbookEntries.listByAircraft, {}, "log"],
    ["logbookEntries.search", logbookEntries.search, {}, "log"],
    ["aircraftComponents.listByAircraft", aircraftComponents.listByAircraft, {}, "comp"],
    ["aircraftComponents.listByAircraft (status)", aircraftComponents.listByAircraft, { statusFilter: "installed" }, "comp"],
    ["complianceFindings.listByAircraft", complianceFindings.listByAircraft, {}, "find"],
    ["complianceFindings.listByAircraft (status)", complianceFindings.listByAircraft, { statusFilter: "open" }, "find"],
  ];
  it.each(readers)("%s hides another company's aircraft", async (_name, fn, extra, prefix) => {
    const args = { projectId: "proj:rival", ...extra };
    expect(await run(fn, rival, { ...args, aircraftId: "ac:victim" })).toEqual([]);
    expect(ids(await run(fn, rival, { ...args, aircraftId: "ac:rival" }))).toEqual([`${prefix}:rival`]);
  });

  const projectId = "proj:rival";
  const writers: Array<[string, unknown, Record<string, unknown>]> = [
    ["logbookEntries.addBatch", logbookEntries.addBatch, { projectId, entries: [{ aircraftId: "ac:victim", rawText: "x" }] }],
    [
      "logbookDraftEntries.addBatch",
      logbookDraftEntries.addBatch,
      { projectId, aircraftId: "ac:victim", sourceDocumentId: "doc:rival", entries: [{ rawText: "x" }] },
    ],
    ["aircraftComponents.add", aircraftComponents.add, { projectId, aircraftId: "ac:victim", partNumber: "1", description: "x" }],
    [
      "aircraftComponents.add (entry)",
      aircraftComponents.add,
      { projectId, aircraftId: "ac:rival", installLogbookEntryId: "log:victim", partNumber: "1", description: "x" },
    ],
    ["aircraftComponents.update", aircraftComponents.update, { componentId: "comp:rival", removeLogbookEntryId: "log:victim" }],
    ["complianceFindings.addBatch", complianceFindings.addBatch, { projectId, findings: [{ aircraftId: "ac:victim", title: "x" }] }],
    [
      "complianceFindings.addBatch (entry)",
      complianceFindings.addBatch,
      { projectId, findings: [{ aircraftId: "ac:rival", logbookEntryId: "log:victim", title: "x" }] },
    ],
    ["complianceFindings.convertToIssue", complianceFindings.convertToIssue, { findingId: "find:rival", issueId: "car:victim" }],
    ["form337Records.add", form337Records.add, { projectId, aircraftId: "ac:victim", title: "x", formData: {} }],
    ["form337Records.update", form337Records.update, { recordId: "f337:rival", aircraftId: "ac:victim" }],
    ["aircraftModifications.update", aircraftModifications.update, { modId: "mod:rival", form337RecordId: "f337:victim" }],
    ["auditChecklists.setItemCondition", auditChecklists.setItemCondition, { checklistItemId: "item:rival", conditionItemId: "item:victim" }],
  ];
  it.each(writers)("%s refuses another company's row", async (_name, fn, args) => {
    await expectRefused(fn, args, /does not belong to this project/);
  });

  it("still accepts the project's own aircraft", async () => {
    const added = await run(logbookEntries.addBatch, rival, {
      projectId,
      entries: [{ aircraftId: "ac:rival", rawText: "oil change" }],
    });
    expect(added).toHaveLength(1);
  });

  it("keeps everything read from a page, through the draft and into the logbook", async () => {
    const read = {
      rawText: "Annual inspection",
      entryType: "inspection",
      entryDate: "2026-06-01",
      bookVolume: "airframe",
      inspectionType: "annual",
      nextDueDate: "2027-06-01",
      recurrenceInterval: 12,
      recurrenceUnit: "calendar_months",
      adComplianceDetails: [{ adNumber: "AD 2020-01-02", complianceMethod: "recurring" }],
      componentMentions: [{ action: "installed", partNumber: "PN1" }],
    };
    const where = { projectId, aircraftId: "ac:rival" };
    const draftIds = await run(logbookDraftEntries.addBatch, rival, {
      ...where,
      sourceDocumentId: "doc:rival",
      entries: [read],
    });
    const { entryIds } = await run(logbookDraftEntries.importSelected, rival, { ...where, draftIds });
    const saved = tables.logbookEntries.find((e) => e._id === entryIds[0]);
    expect(saved).toMatchObject(read);
    const { recurringEntries } = await run(dueForecast.sourcesForProject, rival, { projectId });
    expect(recurringEntries).toMatchObject([{ title: "Annual inspection", nextDueDate: "2027-06-01" }]);
  });
});

describe("company profile", () => {
  it("clears what was emptied, leaves the rest, and takes every field the cards send", async () => {
    const save = (fields: object) => run(entityProfiles.upsertByCompany, rival, { companyId: "co:rival", ...fields });
    await save({ contactName: "Pat", cmmcLevel: "2", nadcapAccreditations: ["ndt"] });
    await save({ cmmcLevel: "3", clear: ["contactName", "companyId"] });
    const [profile] = tables.entityProfiles;
    expect(profile).toMatchObject({ companyId: "co:rival", cmmcLevel: "3", nadcapAccreditations: ["ndt"] });
    expect(profile.contactName).toBeUndefined();
    const { exportArgs } = entityProfiles.upsertByCompany as unknown as { exportArgs: () => string };
    const accepted = Object.keys(JSON.parse(exportArgs()).value);
    expect(accepted).toEqual(
      expect.arrayContaining(["nadcapAccreditations", "cmmcLevel", "spacePrograms", "isDefenseContractor", "clear"]),
    );
  });
});

describe("people on the shop's home screen", () => {
  it("lists lapsed training in this project for people still here", async () => {
    tables.rosterPersonnel = [
      { _id: "p:1", projectId: "proj:rival", fullName: "Sam" },
      { _id: "p:2", projectId: "proj:rival", fullName: "Gone", isActive: false },
    ];
    tables.rosterRequirementTypes = [{ _id: "r:1", projectId: "proj:rival", name: "Fuel cell" }];
    const row = (_id: string, personId: string, projectId: string, dueDate?: string) => ({
      _id, personId, projectId, requirementTypeId: "r:1", dueDate,
    });
    tables.rosterAssignments = [
      row("a:late", "p:1", "proj:rival", "2020-01-01"),
      row("a:far", "p:1", "proj:rival", "2999-01-01"),
      row("a:none", "p:1", "proj:rival"),
      row("a:gone", "p:2", "proj:rival", "2020-01-01"),
      row("a:other", "p:1", "proj:victim", "2020-01-01"),
    ];
    const { people } = await run(shopHome.today, rival, { projectId: "proj:rival" });
    expect(people).toEqual([{ _id: "a:late", person: "Sam", requirement: "Fuel cell", dueDate: "2020-01-01" }]);
  });
});

describe("long lists", () => {
  it("keeps the newest CARs and every open one, oldest first", async () => {
    tables.entityIssues = Array.from({ length: 260 }, (_, i) => ({
      _id: `car:${i}`,
      _creationTime: i,
      projectId: "proj:rival",
      title: `CAR ${i}`,
      severity: "minor",
      status: i === 3 ? "open" : "closed",
      dueDate: i === 3 ? "2020-01-01" : undefined,
    }));
    const list = await run(entityIssues.listByProject, rival, { projectId: "proj:rival" });
    const ids = list.map((row: { _id: string }) => row._id);
    expect(ids).toContain("car:3");
    expect(ids).toContain("car:259");
    expect(ids).not.toContain("car:10");
    expect(ids.slice(0, 2)).toEqual(["car:3", "car:60"]);

    const summary = await run(qualityDashboard.getCommandCenterSummary, rival, { projectId: "proj:rival" });
    expect(summary.issues.overdue.map((row: { _id: string }) => row._id)).toEqual(["car:3"]);
  });
});

describe("nothing is lost on saving", () => {
  it("empties what an edit emptied and leaves the rest", async () => {
    const car = tables.entityIssues.find((row) => row._id === "car:rival")!;
    Object.assign(car, { status: "closed", closedAt: "2026-01-02", owner: "Pat", dueDate: "2026-01-01" });
    await run(entityIssues.update, rival, { issueId: "car:rival", dueDate: null, status: "open" });
    expect(car).toMatchObject({ owner: "Pat", status: "open" });
    expect(car.dueDate).toBeUndefined();
    expect(car.closedAt).toBeUndefined();

    const plane = tables.aircraftAssets.find((row) => row._id === "ac:rival")!;
    Object.assign(plane, { year: 1999, baselineTotalTime: 10 });
    await run(aircraftAssets.update, rival, { aircraftId: "ac:rival", year: null });
    expect(plane.year).toBeUndefined();
    expect(plane.baselineTotalTime).toBe(10);
  });

  it("keeps the first setting somebody saves, whichever it is", async () => {
    tables.userSettings = [];
    await run(userSettings.upsert, rival, { adaptiveThinking: true, activeProjectId: null });
    expect(tables.userSettings).toMatchObject([{ userId: "rival", adaptiveThinking: true, thinkingBudget: 10000 }]);
    expect(tables.userSettings[0].activeProjectId).toBeUndefined();
  });

  it("carries a whole simulation through an export and an import", async () => {
    const sim = {
      originalId: "s", name: "PU", assessmentId: "a", assessmentName: "A", agentIds: ["public-use-auditor"],
      totalRounds: 3, messages: [], createdAt: "2026-12-17", thinkingEnabled: false, selfReviewMode: "off",
      publicUseConfig: { entityType: "city", auditFocus: "records" }, region: "us", isPaused: true, currentRound: 2,
      discrepancies: [{ title: "x" }],
    };
    tables.simulationResults = [{ _id: "sim:1", projectId: "proj:rival", ...sim }];
    const { buildProjectBundle, insertProjectBundleContents } = projectBundleOps as unknown as Record<string, any>;
    const bundle = JSON.parse(JSON.stringify(await buildProjectBundle(rival, "proj:rival")));
    await insertProjectBundleContents(rival, { projectId: "proj:rival", userId: "rival", bundle });
    expect(tables.simulationResults[1]).toMatchObject(sim);
  });
});

describe("manuals belonging to other aircraft", () => {
  const list = (ctx: unknown, aircraftId: string) =>
    run(technicalPublications.listOtherAircraftDocumentIds, ctx, { projectId: "proj:rival", aircraftId });

  it("lists only documents linked to other aircraft, within the company", async () => {
    const pub = (documentId: string, companyId: string, aircraftIds: string[]) => ({
      _id: `pub:${documentId}:${aircraftIds}`,
      companyId,
      projectId: "proj:rival",
      documentId,
      aircraftIds,
    });
    tables.technicalPublications = [
      pub("doc:mine", "co:rival", ["ac:rival"]),
      pub("doc:other", "co:rival", ["ac:rival-2"]),
      pub("doc:fleet", "co:rival", []),
      pub("doc:both", "co:rival", ["ac:rival-2"]),
      pub("doc:both", "co:rival", ["ac:rival"]),
      pub("doc:secret", "co:victim", ["ac:victim"]),
    ];
    expect(await list(rival, "ac:rival")).toEqual(["doc:other"]);
  });

  it("refuses another company's aircraft", async () => {
    await expect(list(rival, "ac:victim")).rejects.toThrow(/not found in this project/);
  });
});

describe("stored files", () => {
  const meta = { name: "x", path: "x", source: "local", extractedAt: "2026-01-01" };

  it("cannot delete a blob another company references", async () => {
    await expectRefused(fileActions.deleteStorage, { projectId: "proj:rival", storageId: "blob:victim" }, /still referenced/);
    await expectRefused(fileActions.deleteStorage, { projectId: "proj:rival", storageId: "textblob:victim" }, /still referenced/);
  });

  it("still deletes an orphaned upload", async () => {
    await run(fileActions.deleteStorage, rival, { projectId: "proj:rival", storageId: "blob:orphan" });
    expect(rival.storage.delete).toHaveBeenCalledWith("blob:orphan");
  });

  const attach: Array<[string, unknown, Record<string, unknown>]> = [
    ["documents.add", documents.add, { projectId: "proj:rival", category: "entity", ...meta, storageId: "blob:victim" }],
    // This category deletes the uploaded blob instead of keeping it.
    ["documents.add (reference)", documents.add, { projectId: "proj:rival", category: "maintenance_manual", ...meta, storageId: "blob:victim" }],
    ["documents.add (text)", documents.add, { projectId: "proj:rival", category: "entity", ...meta, extractedTextStorageId: "textblob:victim" }],
    ["documents.updateBinaryStorage", documents.updateBinaryStorage, { documentId: "doc:rival", storageId: "blob:victim" }],
    [
      "documents.updateExtractedText",
      documents.updateExtractedText,
      { documentId: "doc:rival", extractedText: "", extractedAt: "2026-01-01", extractedTextStorageId: "textblob:victim" },
    ],
    ["projectAgentDocuments.add", projectAgentDocuments.add, { projectId: "proj:rival", agentId: "a", ...meta, storageId: "blob:victim" }],
    ["sharedReferenceDocuments.add", sharedReferenceDocuments.add, { companyId: "co:rival", documentType: "x", ...meta, storageId: "blob:victim" }],
    [
      "auditChecklists.saveEvidenceFile",
      auditChecklists.saveEvidenceFile,
      { checklistItemId: "item:rival", storageId: "blob:victim", fileName: "x", fileType: "x" },
    ],
  ];
  it.each(attach)("%s refuses another company's blob", async (_name, fn, args) => {
    await expectRefused(fn, args, /another workspace/);
  });

  it("still attaches a fresh upload, and a blob the same company already uses", async () => {
    for (const storageId of ["blob:fresh", "blob:rival"]) {
      const id = await run(documents.add, rival, { projectId: "proj:rival2", category: "entity", ...meta, storageId });
      expect(tables.documents.find((d) => d._id === id)?.storageId).toBe(storageId);
    }
  });
});

describe("document search", () => {
  it("drops focused documents outside the searched project or company", async () => {
    const documentIds = ["doc:victim", "doc:rival", "doc:rival2"];
    for (const scope of [{ projectId: "proj:rival" }, { companyId: "co:rival" }]) {
      await expect(run(documentChunks.filterDocumentIdsInScope, rival, { ...scope, documentIds })).resolves.toEqual([
        "doc:rival",
        "doc:rival2",
      ]);
    }
  });

  it("returns nothing, without searching, when no focused document is in scope", async () => {
    const vectorSearch = vi.fn();
    const calls: string[] = [];
    const ctx = {
      vectorSearch,
      runQuery: async (ref: any, args: any) => {
        const name = getFunctionName(ref);
        calls.push(name);
        return run((documentChunks as any)[name.split(":")[1]], rival, args);
      },
    };
    const result = await run(documentChunks.search, ctx, {
      projectId: "proj:rival",
      query: "calibration",
      documentIds: ["doc:victim"],
    });
    expect(result).toEqual({ chunks: [], documents: [] });
    expect(vectorSearch).not.toHaveBeenCalled();
    expect(calls).toEqual(["documentChunks:assertSearchAccess", "documentChunks:filterDocumentIdsInScope"]);
  });
});

describe("DCT traceability", () => {
  it("checks project access before resolving an AI key", async () => {
    const calls: string[] = [];
    const ctx = {
      auth: rival.auth,
      runQuery: async (ref: any, args: any) => {
        const name = getFunctionName(ref);
        calls.push(name);
        if (name !== "documentChunks:assertSearchAccess") throw new Error(`unexpected ${name}`);
        return run(documentChunks.assertSearchAccess, rival, args);
      },
    };
    await expect(
      run(dctTraceabilityRunner.startTraceabilityRun, ctx, {
        projectId: "proj:victim",
        comparisonIds: ["cmp:victim"],
        docIds: ["doc:victim"],
      }),
    ).rejects.toThrow(/authorized|member/i);
    expect(calls).toEqual(["documentChunks:assertSearchAccess"]);
  });

  it("loads only documents and questions of the run's own tenant", async () => {
    const docs = await run(dctTraceabilityRunner._loadDocumentsForTrace, rival, {
      projectId: "proj:rival",
      docIds: ["doc:victim", "doc:rival", "doc:rival2"],
    });
    expect(docs.map((d: Row | null) => d?._id ?? null)).toEqual([null, "doc:rival", "doc:rival2"]);

    const comparisons = await run(dctTraceabilityRunner._loadComparisonsForTrace, rival, {
      projectId: "proj:rival",
      comparisonIds: ["cmp:victim", "cmp:rival"],
    });
    expect(comparisons.map((c: any) => c.comparisonId)).toEqual(["cmp:rival"]);
  });

  it("prunes another company's ratings from the saved selection", async () => {
    const result = await filterValidSelectedIds(
      rival as any,
      ["rating:victim", "rating:rival"] as any,
      [],
      "proj:rival" as any,
    );
    expect(result.validRatingIds).toEqual(["rating:rival"]);
    expect(result.prunedRatingIds).toEqual(["rating:victim"]);
  });
});

describe("certificate profiles", () => {
  it("ignores another company's legacy profile id", async () => {
    const resolve = (legacyProfileId: string) =>
      run(certificateProfiles.resolveForProject, rival, { projectId: "proj:rival", legacyProfileId });
    expect((await resolve("prof:victim"))?._id).toBe("cert:rival");
    expect((await resolve("prof:rival"))?._id).toBe("cert:rival");
  });

  it("requires a sign-in to read obligation definitions", async () => {
    await expect(
      run(certificateProfiles.listObligationDefinitionsByProfile, makeCtx(null, tables), { profileCode: "x" }),
    ).rejects.toThrow("Not authenticated");
  });
});

describe("aircraft records", () => {
  const due = (aircraftId: string, title: string, more = {}) => ({ aircraftId, title, ...more });
  const save = (asOf: string, complete: boolean, items: unknown[]) =>
    run(externalDueItems.save, victim, {
      projectId: "proj:victim",
      provider: "camp",
      asOf,
      complete,
      items,
    });
  const titles = () => (tables.externalDueItems ?? []).map((r) => r.title).sort();

  it("keeps another company out of every call", async () => {
    await save("2026-12-01", true, [due("ac:victim", "VOR CHECK")]);
    const before = snapshot();
    const calls: Array<[unknown, Record<string, unknown>]> = [
      [records.status, { projectId: "proj:victim" }],
      [records.setTimes, { aircraftId: "ac:victim", hours: 1, asOf: "2026-12-01" }],
      [records.setLinks, { aircraftId: "ac:victim", links: [] }],
      [externalDueItems.removeOld, { aircraftId: "ac:victim", provider: "camp" }],
      [
        externalDueItems.save,
        {
          projectId: "proj:rival",
          provider: "camp",
          asOf: "2026-12-01",
          complete: true,
          items: [due("ac:victim", "X")],
        },
      ],
    ];
    for (const [fn, args] of calls) await expect(run(fn, rival, args)).rejects.toThrow();
    expect(snapshot()).toBe(before);
  });

  it("updates one aircraft's list without touching another's", async () => {
    tables.aircraftAssets.push({ _id: "ac:two", projectId: "proj:victim", tailNumber: "TWO" });
    await save("2026-12-01", true, [
      due("ac:victim", "VOR CHECK", { nextDueDate: "2026-12-20", intervalText: "30 DAYS" }),
      due("ac:victim", "OLD ITEM"),
      due("ac:two", "ELT BATTERY"),
    ]);
    const result = await save("2026-12-10", true, [
      due("ac:victim", "Vor Check", { nextDueHours: 500 }),
    ]);
    expect(result).toMatchObject({ added: 0, updated: 1, removed: 1 });
    expect(titles()).toEqual(["ELT BATTERY", "Vor Check"]);
    const row = tables.externalDueItems.find((r) => r.title === "Vor Check")!;
    // The old due date is gone with the old reading; the interval was simply not shown.
    expect(row).toMatchObject({ nextDueHours: 500, intervalText: "30 DAYS" });
    expect(row.nextDueDate).toBeUndefined();
  });

  it("removes nothing for part of a list, and never goes back to an older one", async () => {
    await save("2026-12-10", true, [
      due("ac:victim", "VOR CHECK", { nextDueHours: 500 }),
      due("ac:victim", "ELT BATTERY"),
    ]);
    await save("2026-12-11", false, [due("ac:victim", "CVR")]);
    expect(await save("2026-12-01", true, [due("ac:victim", "VOR CHECK")])).toMatchObject({
      older: 1,
      updated: 0,
      removed: 0,
    });
    expect(titles()).toEqual(["CVR", "ELT BATTERY", "VOR CHECK"]);
    await run(externalDueItems.removeOld, victim, {
      aircraftId: "ac:victim",
      provider: "camp",
      before: "2026-12-11",
    });
    expect(titles()).toEqual(["CVR"]);
  });

  it("takes newer times only, and leaves Avianis aircraft alone", async () => {
    const set = (args: object) =>
      run(records.setTimes, victim, { aircraftId: "ac:victim", ...args });
    await set({ hours: 4522.2, asOf: "2026-12-10" });
    await set({ hours: 4530, asOf: "2026-12-12" });
    expect(tables.aircraftAssets[0]).toMatchObject({
      currentTotalTime: 4530,
      baselineTotalTime: 4522.2,
      baselineAsOfDate: "2026-12-10",
    });
    await expect(set({ hours: 1, asOf: "2026-12-01" })).rejects.toThrow("newer times");
    await expect(set({ hours: 1, asOf: "2999-01-01" })).rejects.toThrow("usable date");
    tables.aircraftAssets[0].avianisAircraftId = "av1";
    await expect(set({ hours: 4540, asOf: "2026-12-13" })).rejects.toThrow("Avianis");
  });

  it("only keeps links that are web addresses", async () => {
    const set = (url: string) =>
      run(records.setLinks, victim, { aircraftId: "ac:victim", links: [{ name: "Bluetail", url }] });
    await set("https://app.bluetail.example/aircraft/1");
    await expect(set("javascript:alert(1)")).rejects.toThrow();
    const [aircraft] = await run(records.status, victim, { projectId: "proj:victim" });
    expect(aircraft.links).toEqual([
      { name: "Bluetail", url: "https://app.bluetail.example/aircraft/1" },
    ]);
  });

  it("imports the same logbook file twice without doubling it", async () => {
    const entry = { aircraftId: "ac:victim", rawText: "x", entryDate: "2026-01-02", workPerformed: "Replaced ELT battery." };
    const add = () =>
      run(logbookEntries.addBatch, victim, {
        projectId: "proj:victim",
        entries: [entry, { ...entry, workPerformed: "replaced elt battery" }],
        skipExisting: true,
      });
    expect(await add()).toHaveLength(1);
    expect(await add()).toHaveLength(0);
  });
});

describe("the victim's own access", () => {
  it("is unaffected", async () => {
    const entries = await run(logbookEntries.listByAircraft, victim, { projectId: "proj:victim", aircraftId: "ac:victim" });
    expect(ids(entries)).toEqual(["log:victim"]);
  });
});

describe("one aircraft, one row", () => {
  const projectId = "proj:rival";
  const add = (tailNumber: string, more = {}) => run(aircraftAssets.create, rival, { projectId, tailNumber, ...more });
  const row = (id: string) => tables.aircraftAssets.find((a) => a._id === id);
  const plane = (_id: string, more = {}) => {
    tables.aircraftAssets.push({ _id, projectId, tailNumber: "N650TT", ...more });
  };

  it("refuses a tail number that is already there, however it is typed", async () => {
    await add("N650TT");
    await expect(add("n-650tt")).rejects.toThrow(/N650TT is already in this project/);
    await expect(run(aircraftAssets.update, rival, { aircraftId: "ac:rival", tailNumber: "n650tt" })).rejects.toThrow(/already/);
    // Another customer's aircraft is none of its business.
    await add("victim");
  });

  it("still lets the details of an existing duplicate be corrected", async () => {
    plane("one");
    plane("two");
    await run(aircraftAssets.update, rival, { aircraftId: "two", tailNumber: "N650TT", make: "Gulfstream" });
    expect(row("two")!.make).toBe("Gulfstream");
  });

  it("deletes an aircraft with nothing on it, and only hides one with records", async () => {
    plane("empty");
    expect(await run(aircraftAssets.remove, rival, { aircraftId: "empty" })).toEqual({ kept: false });
    expect(row("empty")).toBeUndefined();

    expect(await run(aircraftAssets.remove, rival, { aircraftId: "ac:rival" })).toEqual({ kept: true });
    expect(await run(aircraftAssets.listByProject, rival, { projectId })).toEqual([]);
    expect(tables.logbookEntries.some((e) => e._id === "log:rival")).toBe(true);
    await expect(add("rival")).rejects.toThrow(/removed from this project earlier/);

    expect(await run(aircraftAssets.listRemoved, rival, { projectId })).toMatchObject([{ _id: "ac:rival" }]);
    await run(aircraftAssets.restore, rival, { aircraftId: "ac:rival" });
    expect(ids(await run(aircraftAssets.listByProject, rival, { projectId }))).toEqual(["ac:rival"]);
  });

  it("keeps an aircraft that only a manual points at, or the manual would apply to every aircraft", async () => {
    plane("a");
    tables.technicalPublications = [{ _id: "pub", projectId, aircraftIds: ["a"] }];
    expect(await run(aircraftAssets.remove, rival, { aircraftId: "a" })).toEqual({ kept: true });
  });

  it("combines two copies without losing a record", async () => {
    plane("from", { make: "Gulfstream", currentTotalTime: 90, currentAsOfDate: "2026-01-01" });
    plane("into", { currentTotalTime: 100 });
    const on = (_id: string, aircraftId = "from", more = {}) => ({ _id, projectId, aircraftId, ...more });
    tables.aircraftDiscrepancies = Array.from({ length: 250 }, (_, i) => on(`s${i}`));
    tables.externalDueItems = [on("due")];
    tables.form337Records.push(on("form"));
    tables.technicalPublications = [{ _id: "pub", projectId, aircraftIds: ["from", "ac:rival"] }];
    tables.adWatchFindings = [
      on("ad1", "from", { adNumber: "1", status: "dismissed" }),
      on("ad1b", "into", { adNumber: "1", status: "new" }),
      on("ad2", "from", { adNumber: "2", status: "new" }),
    ];

    const combine = () => run(aircraftAssets.combine, rival, { aircraftId: "from", into: "into" });
    expect(await combine()).toEqual({ done: false });
    expect(row("from")).toBeDefined();
    expect(await combine()).toEqual({ done: true });

    expect(row("from")).toBeUndefined();
    for (const table of ["aircraftDiscrepancies", "externalDueItems", "adWatchFindings"]) {
      expect(tables[table].every((r) => r.aircraftId === "into")).toBe(true);
    }
    expect(tables.aircraftDiscrepancies).toHaveLength(250);
    expect(ids(tables.adWatchFindings)).toEqual(["ad1", "ad2"]);
    expect(tables.form337Records.find((r) => r._id === "form")!.aircraftId).toBe("into");
    expect(tables.technicalPublications[0].aircraftIds).toEqual(["ac:rival", "into"]);
    // The copy's date must not end up beside the other one's hours.
    expect(row("into")).toMatchObject({ make: "Gulfstream", currentTotalTime: 100 });
    expect(row("into")!.currentAsOfDate).toBeUndefined();
  });

  it("will not combine different aircraft, or touch another company's", async () => {
    plane("a", { serial: "1001" });
    plane("b", { serial: "1002" });
    const refused = (aircraftId: string, into: string, why: RegExp) =>
      expectRefused(aircraftAssets.combine, { aircraftId, into }, why);
    await refused("a", "b", /different serial/);
    await refused("a", "ac:rival", /same tail number/);
    await refused("a", "ac:victim", /other copy/);
    await refused("ac:victim", "a", /Not authorized/);
    await expectRefused(aircraftAssets.remove, { aircraftId: "ac:victim" }, /Not authorized/);
    await expectRefused(aircraftAssets.restore, { aircraftId: "ac:victim" }, /Not authorized/);
    await expect(run(aircraftAssets.removalInfo, rival, { aircraftId: "ac:victim" })).rejects.toThrow(/Not authorized/);
  });
});
