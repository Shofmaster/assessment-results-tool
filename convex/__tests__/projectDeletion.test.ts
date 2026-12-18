import { beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import schema from "../schema";
import * as adWatch from "../adWatch";
import * as calendarFeed from "../calendarFeed";
import * as checklistSeries from "../checklistSeries";
import * as dctCompliance from "../dctCompliance";
import * as documentChunks from "../documentChunks";
import * as entityIssues from "../entityIssues";
import * as libraryFolders from "../libraryFolders";
import * as manuals from "../manuals";
import * as projectDeletion from "../projectDeletion";
import * as projects from "../projects";
import * as technicalPublications from "../technicalPublications";
import { KEPT_ON_PROJECT_DELETE, PROJECT_TABLES, projectIndexOf } from "../lib/projectDeletionPlan";

// ---------------------------------------------------------------------------
// The schema, read as data
// ---------------------------------------------------------------------------

type SchemaTable = {
  indexes: Map<string, string[]>;
  /** Every table this one points at, however deep the id is nested. */
  refs: Set<string>;
  /** Tables it points at with a plain required field: it cannot exist without that row. */
  requiredRefs: Set<string>;
};

function collectRefs(node: any, into: Set<string>): Set<string> {
  if (Array.isArray(node)) node.forEach((child) => collectRefs(child, into));
  else if (node && typeof node === "object") {
    if (node.type === "id") into.add(node.tableName);
    Object.values(node).forEach((child) => collectRefs(child, into));
  }
  return into;
}

const tablesInSchema = new Map<string, SchemaTable>(
  Object.entries(schema.tables).map(([name, definition]) => {
    const exported = (definition as any).export();
    const fields = Object.values(exported.documentType.value) as any[];
    return [
      name,
      {
        indexes: new Map(exported.indexes.map((i: any) => [i.indexDescriptor, i.fields])),
        refs: collectRefs(exported.documentType, new Set()),
        requiredRefs: new Set(
          fields.filter((f) => !f.optional && f.fieldType.type === "id").map((f) => f.fieldType.tableName as string),
        ),
      },
    ];
  }),
);

const deleted = PROJECT_TABLES.map((entry) => entry.table as string);
const children = PROJECT_TABLES.flatMap((entry) => (entry.children ?? []).map((c) => c.table as string));
const kept = Object.keys(KEPT_ON_PROJECT_DELETE);

describe("project deletion plan", () => {
  it("decides about every table that points at a project", () => {
    const pointing = [...tablesInSchema].filter(([, t]) => t.refs.has("projects")).map(([name]) => name);
    expect(pointing.length).toBeGreaterThan(50); // the schema is really being read
    const undecided = pointing.filter((name) => !deleted.includes(name) && !kept.includes(name));
    expect(
      undecided,
      "Add these to PROJECT_TABLES or KEPT_ON_PROJECT_DELETE in convex/lib/projectDeletionPlan.ts",
    ).toEqual([]);
  });

  it("decides once about each table, and only about tables that exist", () => {
    const all = [...deleted, ...children, ...kept];
    expect(all.filter((name, i) => all.indexOf(name) !== i)).toEqual([]);
    expect(all.filter((name) => !tablesInSchema.has(name))).toEqual([]);
  });

  it("leaves no row behind that only makes sense with a deleted one", () => {
    const orphans = [...tablesInSchema]
      .filter(([name]) => !deleted.includes(name) && !children.includes(name) && !kept.includes(name))
      .filter(([, t]) => [...t.requiredRefs].some((ref) => deleted.includes(ref)))
      .map(([name]) => name);
    expect(orphans, "Add these as children in PROJECT_TABLES").toEqual([]);
  });

  it("names indexes that exist and start with the right field", () => {
    for (const entry of PROJECT_TABLES) {
      const index = tablesInSchema.get(entry.table)!.indexes.get(projectIndexOf(entry));
      expect(index?.[0], `${entry.table}.${projectIndexOf(entry)}`).toBe("projectId");
      for (const child of entry.children ?? []) {
        expect(tablesInSchema.get(child.table)!.indexes.get(child.index)?.[0], child.table).toBe(child.field);
      }
    }
  });

  it("deletes stored files for exactly the tables that hold them", () => {
    const withFiles = deleted.filter((name) => tablesInSchema.get(name)!.refs.has("_storage"));
    expect(PROJECT_TABLES.filter((e) => e.hasFiles).map((e) => e.table).sort()).toEqual(withFiles.sort());
    expect(children.filter((name) => tablesInSchema.get(name)!.refs.has("_storage"))).toEqual([]);
  });

  it("unlinks company rows only where a row can belong to a company instead of a project", () => {
    for (const entry of PROJECT_TABLES.filter((e) => e.companyRowsStay)) {
      const table = tablesInSchema.get(entry.table)!;
      expect(table.refs.has("companies"), entry.table).toBe(true);
      expect(table.requiredRefs.has("projects"), entry.table).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// The functions, on an in-memory database
// ---------------------------------------------------------------------------

type Row = Record<string, any> & { _id: string };

let tables: Record<string, Row[]>;
let files: Set<string>;
let scheduled: Array<{ delay: number; fn: unknown; args: any }>;

function makeCtx(subject: string | null = "owner") {
  let nextId = 0;
  let paginated = false;
  const find = (id: string) => Object.values(tables).flat().find((row) => row._id === id) ?? null;
  const read = (rows: Row[]): any => ({
    order: () => read(rows),
    collect: async () => [...rows],
    first: async () => rows[0] ?? null,
    unique: async () => rows[0] ?? null,
    take: async (n: number) => rows.slice(0, n),
    paginate: async ({ cursor, numItems }: { cursor: string | null; numItems: number }) => {
      if (paginated) throw new Error("Convex allows one paginated query per function");
      paginated = true;
      const from = Number(cursor ?? 0);
      const page = rows.slice(from, from + numItems);
      return { page, isDone: from + numItems >= rows.length, continueCursor: String(from + numItems) };
    },
  });
  const filtered = (table: string) => (_index: string, build?: (q: any) => unknown) => {
    const tests: Array<(row: Row) => boolean> = [];
    const q: any = {
      eq: (field: string, value: unknown) =>
        (tests.push((row) => field.split(".").reduce<any>((at, key) => at?.[key], row) === value), q),
      lt: (field: string, value: any) => (tests.push((row) => row[field] < value), q),
      search: () => q,
    };
    build?.(q);
    return read((tables[table] ?? []).filter((row) => tests.every((test) => test(row))));
  };
  return {
    auth: { getUserIdentity: async () => (subject ? { subject } : null) },
    storage: {
      getUrl: async (id: string) => (files.has(id) ? `https://files/${id}` : null),
      delete: vi.fn(async (id: string) => {
        if (!files.delete(id)) throw new Error(`storage id ${id} not found`);
      }),
    },
    scheduler: {
      runAfter: async (delay: number, ref: any, args: any) => {
        const name = getFunctionName(ref).split(":")[1] as "eraseBatch" | "restoreBatch";
        scheduled.push({ delay, fn: projectDeletion[name], args });
      },
    },
    db: {
      system: { get: async (id: string) => (files.has(id) ? { _id: id } : null) },
      get: async (id: string) => find(id),
      insert: async (table: string, value: Record<string, any>) => {
        const _id = `${table}:new${(nextId += 1)}`;
        (tables[table] ??= []).push({ _id, ...value });
        return _id;
      },
      patch: async (id: string, value: Record<string, any>) => void Object.assign(find(id)!, value),
      delete: async (id: string) => {
        for (const rows of Object.values(tables)) {
          const at = rows.findIndex((row) => row._id === id);
          if (at >= 0) rows.splice(at, 1);
        }
      },
      query: (table: string) => ({
        ...read(tables[table] ?? []),
        filter: () => read((tables[table] ?? []).filter((row) => !row.closedAt)), // the only use: open occurrences
        withIndex: filtered(table),
        withSearchIndex: filtered(table),
      }),
    },
  };
}

const run = (fn: unknown, args: Record<string, unknown>, ctx: unknown = makeCtx()): Promise<any> =>
  (fn as { _handler: (ctx: unknown, args: unknown) => Promise<any> })._handler(ctx, args);

const DAY = 24 * 60 * 60 * 1000;

/** Let the hold run out and the hourly job notice. */
async function endHold() {
  for (const row of tables.projectDeletions) row.updatedAt -= 31 * DAY;
  await run(projectDeletion.tick, {});
}

const removeProject = () => run(projects.remove, { projectId: "p1", confirmName: "Hangar 1" });

/** Run scheduled batches, each as its own transaction, until none are left. */
async function drain(limit = 2000): Promise<number[]> {
  const delays: number[] = [];
  while (scheduled.length > 0) {
    if (delays.length >= limit) throw new Error("purge does not terminate");
    const job = scheduled.shift()!;
    delays.push(job.delay);
    await run(job.fn, job.args);
  }
  return delays;
}

const rowsOf = (projectId: string) =>
  Object.entries(tables).flatMap(([table, rows]) =>
    table === "projectDeletions" ? [] : rows.filter((row) => row.projectId === projectId).map((row) => row._id),
  );

beforeEach(() => {
  scheduled = [];
  files = new Set();
  tables = {
    projects: [
      { _id: "p1", name: "Hangar 1", userId: "owner", companyId: "co" },
      { _id: "p2", name: "Hangar 2", userId: "owner", companyId: "co" },
    ],
    users: [{ _id: "u1", clerkUserId: "owner", role: "user" }],
    companyMemberships: [{ _id: "m1", companyId: "co", userId: "owner", role: "company_admin", status: "active" }],
  };
  for (const entry of PROJECT_TABLES) {
    for (const projectId of ["p1", "p2"]) {
      const id = `${entry.table}:${projectId}`;
      (tables[entry.table] ??= []).push({ _id: id, projectId, userId: "owner" });
      for (const child of entry.children ?? []) {
        (tables[child.table] ??= []).push({ _id: `${child.table}:${projectId}`, [child.field]: id });
      }
    }
  }
});

describe("deleting a project", () => {
  it("removes the project at once and records who deleted it", async () => {
    await removeProject();
    expect(tables.projects.map((p) => p._id)).toEqual(["p2"]);
    expect(tables.projectDeletions).toMatchObject([
      { projectId: "p1", project: { name: "Hangar 1", companyId: "co" }, requestedBy: "owner", status: "held" },
    ]);
    await expect(run(projects.get, { projectId: "p1" })).rejects.toThrow("Project not found");
  });

  it("changes nothing when the typed name is wrong or the person may not delete it", async () => {
    await expect(run(projects.remove, { projectId: "p1", confirmName: "nope" })).rejects.toThrow("does not match");
    tables.companyMemberships[0].role = "company_user";
    await expect(removeProject()).rejects.toThrow("Not authorized");
    expect(tables.projects).toHaveLength(2);
    expect(scheduled).toEqual([]);
  });

  it("erases every project table and touches nothing in another project", async () => {
    const others = rowsOf("p2");
    await removeProject();
    await endHold();
    await drain();
    expect(rowsOf("p1")).toEqual([]);
    expect(rowsOf("p2")).toEqual(others);
    for (const name of children) expect(tables[name].map((r) => r._id)).toEqual([`${name}:p2`]);
    expect(tables.projectDeletions[0].status).toBe("erased");
  });

  it("splits large tables and large parents over many transactions", async () => {
    for (let i = 0; i < 950; i += 1) {
      tables.logbookEntries.push({ _id: `log:${i}`, projectId: "p1" });
      tables.publicationSections.push({ _id: `sec:${i}`, publicationId: "technicalPublications:p1" });
    }
    await removeProject();
    await endHold();
    const total = () => Object.values(tables).flat().length;
    while (scheduled.length > 0) {
      const before = total();
      const job = scheduled.shift()!;
      await run(job.fn, job.args);
      expect(before - total()).toBeLessThanOrEqual(400);
    }
    expect(rowsOf("p1")).toEqual([]);
    expect(tables.publicationSections.map((r) => r._id)).toEqual(["publicationSections:p2"]);
  });

  it("holds the data for 30 days, then starts erasing", async () => {
    const before = rowsOf("p1");
    await removeProject();
    tables.projectDeletions[0].updatedAt -= 29 * DAY;
    await run(projectDeletion.tick, {});
    expect(scheduled).toEqual([]);
    expect(rowsOf("p1")).toEqual(before);
    tables.projectDeletions[0].updatedAt -= 2 * DAY;
    await run(projectDeletion.tick, {});
    expect(tables.projectDeletions[0].status).toBe("erasing");
    expect(scheduled).toHaveLength(1);
  });

  it("deletes stored files, except one another project still uses or one already gone", async () => {
    files = new Set(["scan", "text", "photo", "agent", "shared"]);
    Object.assign(tables.documents[0], { storageId: "scan", extractedTextStorageId: "text" });
    Object.assign(tables.checklistItemEvidence[0], { storageId: "photo" });
    Object.assign(tables.projectAgentDocuments[0], { storageId: "agent" });
    tables.documents.push({ _id: "d3", projectId: "p1", storageId: "shared" });
    tables.documents.push({ _id: "d4", projectId: "p1", storageId: "already-gone" });
    tables.documents.find((d) => d._id === "documents:p2")!.storageId = "shared";
    await removeProject();
    await endHold();
    await drain();
    expect([...files]).toEqual(["shared"]);
    expect(tables.projectDeletions[0]).toMatchObject({ status: "erased", filesDeleted: 4 });
  });

  it("keeps the company's profile, ratings and apps, without the link to the project", async () => {
    tables.certificateProfiles[0].companyId = "co";
    await removeProject();
    await endHold();
    await drain();
    const row = tables.certificateProfiles.find((r) => r._id === "certificateProfiles:p1");
    expect(row).toMatchObject({ companyId: "co", projectId: undefined });
  });

  it("never erases a project that still exists, or one that is only held", async () => {
    const before = rowsOf("p1");
    tables.projectDeletions = [{ _id: "x", projectId: "p1", project: {}, status: "erasing", rowsDeleted: 0 }];
    await run(projectDeletion.eraseBatch, { deletionId: "x", step: 0 });
    await removeProject();
    const held = tables.projectDeletions.find((row) => row.status === "held")!;
    await run(projectDeletion.eraseBatch, { deletionId: held._id, step: 0 });
    expect(rowsOf("p1")).toEqual(before);
  });

  it("picks up chains that broke off, and leaves busy and finished ones alone", async () => {
    const old = Date.now() - 2 * 60 * 60 * 1000;
    tables.projectDeletions = [
      { _id: "erase", status: "erasing", updatedAt: old },
      { _id: "restore", status: "restoring", updatedAt: old },
      { _id: "sweep", status: "restoreSweep", updatedAt: old },
      { _id: "busy", status: "erasing", updatedAt: Date.now() },
      { _id: "held", status: "held", updatedAt: old },
      { _id: "erased", status: "erased", updatedAt: old },
      { _id: "restored", status: "restored", updatedAt: old },
    ];
    await run(projectDeletion.tick, {});
    expect(scheduled.map((job) => [job.args.deletionId, job.fn])).toEqual([
      ["erase", projectDeletion.eraseBatch],
      ["restore", projectDeletion.restoreBatch],
      ["sweep", projectDeletion.restoreBatch],
    ]);
  });
});

describe("restoring a project", () => {
  const restore = (ctx?: unknown) =>
    run(projectDeletion.restore, { deletionId: tables.projectDeletions[0]._id }, ctx ?? makeCtx());

  it("brings back the project and every record, file and company link", async () => {
    files = new Set(["scan"]);
    tables.documents[0].storageId = "scan";
    tables.certificateProfiles[0].companyId = "co";
    for (let i = 0; i < 450; i += 1) tables.logbookEntries.push({ _id: `log:${i}`, projectId: "p1" });
    const [mine, others] = [rowsOf("p1"), rowsOf("p2")];
    await removeProject();
    const id = await restore();
    expect(tables.projects.find((p) => p._id === id)).toMatchObject({ name: "Hangar 1", companyId: "co", userId: "owner" });

    const delays: number[] = [];
    while (scheduled.length > 0) {
      const job = scheduled.shift()!;
      delays.push(job.delay);
      // Written by an action that started before the project was deleted.
      if (job.delay > 0) tables.documentChunks.push({ _id: "late", projectId: "p1" });
      await run(job.fn, job.args);
    }
    expect(Math.max(...delays)).toBeGreaterThan(10 * 60 * 1000); // longer than any action may run
    expect(rowsOf("p1")).toEqual([]);
    expect(rowsOf(id).sort()).toEqual([...mine, "late"].sort());
    expect(rowsOf("p2")).toEqual(others);
    expect([...files]).toEqual(["scan"]);
    expect(tables.projectDeletions[0].status).toBe("restored");
    expect(await run(projects.get, { projectId: id })).toMatchObject({ name: "Hangar 1" });
  });

  it("needs the same permission as deleting", async () => {
    await removeProject();
    await expect(restore(makeCtx("stranger"))).rejects.toThrow();
    tables.companyMemberships[0].role = "company_user";
    await expect(restore()).rejects.toThrow("Not authorized");
    await expect(run(projectDeletion.listRestorable, { companyId: "co" })).rejects.toThrow("Not authorized");
    tables.projectDeletions[0].project.companyId = undefined;
    await expect(restore(makeCtx("stranger"))).rejects.toThrow("Not authorized");
    expect(tables.projects).toHaveLength(1);
  });

  it("cannot happen twice or once erasing has started", async () => {
    await removeProject();
    await restore();
    await expect(restore()).rejects.toThrow("no longer");
    tables.projectDeletions[0].status = "erasing";
    await expect(restore()).rejects.toThrow("no longer");
  });

  it("is offered to the company, or to the owner of a personal project, while held", async () => {
    await removeProject();
    const listed = await run(projectDeletion.listRestorable, { companyId: "co" });
    expect(listed).toMatchObject([{ name: "Hangar 1", deletionId: tables.projectDeletions[0]._id }]);
    expect(listed[0].erasedAfter - listed[0].deletedAt).toBe(30 * DAY);
    expect(await run(projectDeletion.listRestorable, {})).toEqual([]);
    tables.projectDeletions[0].project.companyId = undefined;
    expect(await run(projectDeletion.listRestorable, {})).toHaveLength(1);
    expect(await run(projectDeletion.listRestorable, {}, makeCtx("stranger"))).toEqual([]);
  });
});

describe("while the data is held, it is out of reach", () => {
  it("stops the calendar feed link", async () => {
    const token = "a".repeat(32);
    tables.calendarFeedTokens[0].token = token;
    tables.aircraftAssets[0].tailNumber = "N1";
    expect(await run(calendarFeed.feedSourcesByToken, { token })).not.toBeNull();
    await removeProject();
    expect(await run(calendarFeed.feedSourcesByToken, { token })).toBeNull();
  });

  it("hides it from company search, the company library and the person's manuals", async () => {
    for (const row of [...tables.documentChunks, ...tables.technicalPublications]) row.companyId = "co";
    await removeProject();
    const hits = await run(documentChunks.keywordSearchChunks, { companyId: "co", query: "gear", limit: 10 });
    expect(hits.map((r: Row) => r._id)).toEqual(["documentChunks:p2"]);
    const byId = await run(documentChunks.getChunksByIds, { chunkIds: ["documentChunks:p1", "documentChunks:p2"] });
    expect(byId.map((r: Row) => r._id)).toEqual(["documentChunks:p2"]);
    const library = await run(technicalPublications.listByCompany, { companyId: "co" });
    expect(library.map((r: Row) => r._id)).toEqual(["technicalPublications:p2"]);
    const own = await run(manuals.listForCurrentUser, {});
    expect(own.map((r: Row) => r._id)).toEqual(["manuals:p2"]);
    await expect(run(manuals.listRevisions, { manualId: "manuals:p1" })).rejects.toThrow("Not authorized");
  });
});

describe("while the data is held, background work leaves it alone", () => {
  it("skips its AD checks, checklists, DCT reminders, DCT runs and CARs", async () => {
    for (const row of tables.adWatchSubscriptions) Object.assign(row, { enabled: true, frequency: "daily" });
    for (const row of tables.dctProjectSettings) row.nextDueAt = "2020-01-01";
    for (const row of tables.dctTraceabilityRuns) {
      Object.assign(row, { status: "running", processed: 0, total: 5, lastHeartbeatAt: "2020-01-01" });
    }
    for (const row of tables.checklistSeries) row.isRecurring = true;
    for (const row of tables.auditChecklistRuns) {
      Object.assign(row, { checklistSeriesId: `checklistSeries:${row.projectId}`, nextCycleDue: "2020-01-01", createdAt: "x" });
    }
    await removeProject();
    const held = rowsOf("p1");

    const due = await run(adWatch.internalListDueSubscriptions, {});
    expect(due.map((s: Row) => s.projectId)).toEqual(["p2"]);
    await run(dctCompliance.weeklyScheduleTick, {});
    await run(checklistSeries.autoAdvanceOverdueSeries, {});
    expect(rowsOf("p1")).toEqual(held);
    expect(tables.auditChecklistRuns).toHaveLength(3); // p2's next cycle only
    expect(await run(dctCompliance._getTraceabilityRun, { runId: "dctTraceabilityRuns:p1" })).toBeNull();
    expect(await run(dctCompliance._getTraceabilityRun, { runId: "dctTraceabilityRuns:p2" })).not.toBeNull();
    const cars = await run(entityIssues.listAllInternal, {});
    expect(cars.map((r: Row) => r._id)).toEqual(["entityIssues:p2"]);
  });

  it("survives its library folder being deleted", async () => {
    tables.libraryFolders = [{ _id: "folder", companyId: "co", name: "AMM" }];
    for (const row of tables.technicalPublications) Object.assign(row, { companyId: "co", folderId: "folder" });
    await removeProject();
    await run(libraryFolders.remove, { folderId: "folder", mode: "deleteAll" });
    expect(tables.technicalPublications).toMatchObject([{ _id: "technicalPublications:p1", folderId: undefined }]);
  });
});

describe("copy of the records", () => {
  async function exportAll(ctx?: () => unknown) {
    const rows: Record<string, string[]> = {};
    const exportedFiles: any[] = [];
    let next: any = { step: 0, cursor: null };
    while (next) {
      const page = await run(projectDeletion.exportRecordsPage, { projectId: "p1", ...next }, ctx?.() ?? makeCtx());
      for (const t of page.tables) (rows[t.table] ??= []).push(...t.rows.map((r: Row) => r._id));
      exportedFiles.push(...page.files);
      next = page.next;
    }
    return { rows, files: exportedFiles };
  }

  it("holds everything deleting would erase, page by page, and nothing from another project", async () => {
    for (let i = 0; i < 450; i += 1) tables.logbookEntries.push({ _id: `log:${i}`, projectId: "p1" });
    files = new Set(["scan"]);
    Object.assign(tables.documents[0], { storageId: "scan", name: "logbook.pdf" });
    const copy = await exportAll();
    const expected = PROJECT_TABLES.filter((e) => !e.notExported).flatMap((e) => [
      e.table as string,
      ...(e.children ?? []).map((c) => c.table as string),
    ]);
    expect(Object.keys(copy.rows).sort()).toEqual(expected.sort());
    expect(copy.rows.logbookEntries).toHaveLength(451);
    expect(Object.values(copy.rows).flat().filter((id) => id.endsWith(":p2"))).toEqual([]);
    expect(copy.files).toEqual([
      { table: "documents", recordId: "documents:p1", name: "logbook.pdf", url: "https://files/scan" },
    ]);
  });

  it("needs the same permission as deleting", async () => {
    tables.companyMemberships[0].role = "company_user";
    await expect(exportAll()).rejects.toThrow("Not authorized");
    await expect(exportAll(() => makeCtx("stranger"))).rejects.toThrow();
  });
});
