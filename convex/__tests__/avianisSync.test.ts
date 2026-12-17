import { afterEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import * as avianis from "../avianisIntegration";

/** Runs the real sync against a pretend Avianis API and records what it writes. */
const settings = {
  userId: "u1",
  avianisAuthMethod: "api_key",
  avianisBaseUrl: "https://avianis.test/",
  avianisApiKey: "test-key",
};

type Route = (path: string) => { status?: number; body: unknown } | undefined;

async function sync(route: Route, over: object = {}) {
  const mine = { ...settings, ...over };
  const writes: Array<{ name: string; args: Record<string, any> }> = [];
  const calls: Array<{ path: string; auth: string }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: { headers: Record<string, string> }) => {
      const path = url.replace("https://avianis.test", "");
      calls.push({ path, auth: init.headers.Authorization });
      const { status = 200, body } = route(path) ?? { body: [] };
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    }),
  );
  const ctx = {
    runQuery: async (fn: any) => {
      const name = getFunctionName(fn);
      if (name.endsWith("_currentUserId")) return "u1";
      if (name.endsWith("_getSettingsForUser")) return mine;
      return [];
    },
    runMutation: async (fn: any, args: Record<string, any>) => {
      const name = getFunctionName(fn).split(":")[1];
      writes.push({ name, args });
      return name === "_upsertAircraft" ? `asset-${args.tailNumber}` : undefined;
    },
  };
  const result = await (avianis.syncAll as any)._handler(ctx, { projectId: "p1" });
  return { result, calls, named: (name: string) => writes.filter((w) => w.name === name).map((w) => w.args) };
}

const AIRCRAFT = { id: "a1", tailNumber: "N650GA", serialNumber: "6001", year: "2015" };
const fleet: Route = (path) => {
  if (path === "/connect/v2/Aircraft?Page=1") return { body: [AIRCRAFT] };
  if (path.endsWith("/totals")) return { body: { hours: 4522.2, landings: 1681, componentTotals: [{ cycles: 10 }, { cycles: 12 }] } };
  return undefined;
};
const event = (id: string, extra = {}) => ({
  id: `e-${id}`,
  aircraft: "N650GA",
  discrepancies: [{ id, description: " HYD LEAK ", ...extra }],
});

afterEach(() => vi.unstubAllGlobals());

describe("Avianis sync", () => {
  it("brings over aircraft times and discrepancies, and closes ones that are gone", async () => {
    const { result, named } = await sync(
      (p) =>
        fleet(p) ??
        (p.endsWith("offLineEvent?Page=1")
          ? { body: { data: [event("d1"), event("d2", { deferralType: "MEL", melCategory: "C", deferredUntilDate: "2026-12-20" }), event("d3", { closedDate: "2026-12-01" })] } }
          : undefined),
    );
    expect(result).toMatchObject({ aircraftSynced: 1, discrepanciesSynced: 3, error: null });
    expect(named("_upsertAircraft")[0]).toMatchObject({ currentTotalTime: 4522.2, currentTotalLandings: 1681, currentTotalCycles: 12 });
    expect(named("_upsertDiscrepancy").map((d) => d.status)).toEqual(["open", "deferred", "closed"]);
    expect(named("_softCloseDiscrepanciesNotInList")[0].keepExternalIds).toEqual(["d1", "d2", "d3"]);
  });

  it("closes nothing when a later page fails, because open items may be on it", async () => {
    const { named } = await sync(
      (p) =>
        fleet(p) ??
        (p.endsWith("offLineEvent?Page=1")
          ? { body: [event("d1")] }
          : p.endsWith("offLineEvent?Page=2")
            ? { status: 500, body: "busy" }
            : undefined),
    );
    expect(named("_softCloseDiscrepanciesNotInList")).toEqual([]);
  });

  it("closes nothing when there are more pages than it reads", async () => {
    let n = 0;
    const { named } = await sync((p) => fleet(p) ?? (p.includes("offLineEvent") ? { body: [event(`d${(n += 1)}`)] } : undefined));
    expect(named("_softCloseDiscrepanciesNotInList")).toEqual([]);
  });

  it("keeps the last known times when Avianis will not give them", async () => {
    const { named } = await sync((p) => (p.endsWith("/totals") ? { status: 500, body: "busy" } : fleet(p)));
    const row = { _id: "asset", projectId: "p1", avianisAircraftId: "a1", currentTotalTime: 4500, currentAsOfDate: "2026-12-01" };
    const patch = vi.fn();
    const table: any = { withIndex: () => table, filter: () => table, first: async () => row };
    await (avianis._upsertAircraft as any)._handler({ db: { query: () => table, patch } }, named("_upsertAircraft")[0]);
    // Convex deletes a field that is patched with undefined.
    const written = patch.mock.calls[0][1];
    expect("currentTotalTime" in written).toBe(false);
    // Old hours must not be given today's date.
    expect("currentAsOfDate" in written).toBe(false);
  });

  it("matches an event to its aircraft however the tail is punctuated", async () => {
    const { named } = await sync(
      (p) => fleet(p) ?? (p.endsWith("offLineEvent?Page=1") ? { body: [{ ...event("d1"), aircraft: "n-650ga" }] } : undefined),
    );
    expect(named("_upsertDiscrepancy")).toHaveLength(1);
  });
});

describe("signing in to Avianis", () => {
  const login = {
    avianisAuthMethod: "oauth2",
    avianisClientId: "id",
    avianisClientSecret: "secret",
  };
  const token = (p: string, t: string) =>
    p === "/oauth/token" ? { body: { access_token: t, expires_in: 3600 } } : undefined;

  it("signs in once for a whole sync", async () => {
    const { calls } = await sync((p) => token(p, "new") ?? fleet(p), { ...login });
    expect(calls.filter((c) => c.path === "/oauth/token")).toHaveLength(1);
  });

  it("signs in again when the saved token is refused, and carries on", async () => {
    let refused = 0;
    const { result, calls } = await sync(
      (p) => token(p, "new") ?? (p.endsWith("Aircraft?Page=1") && (refused += 1) === 1 ? { status: 401, body: "" } : fleet(p)),
      { ...login, avianisCachedToken: "old", avianisCachedTokenExpiresAt: Date.now() + 1e6 },
    );
    expect(result.aircraftSynced).toBe(1);
    expect(calls.map((c) => c.auth).slice(0, 3)).toEqual(["Bearer old", expect.stringMatching(/^Basic /), "Bearer new"]);
  });

  it("gives up after one more try", async () => {
    await expect(
      sync((p) => token(p, "new") ?? { status: 401, body: "no" }, { ...login }),
    ).rejects.toThrow(/401/);
  });
});

describe("automatic sync", () => {
  const start = async (tables: Record<string, any[]>) => {
    const setting: Record<string, any> = { _id: "set", userId: "u1", avianisAutoSyncProjectId: "p1" };
    const all: Record<string, any[]> = { userSettings: [setting], ...tables };
    const rows = (t: string): any => ({
      withIndex: () => rows(t),
      first: async () => all[t]?.[0] ?? null,
      unique: async () => all[t]?.[0] ?? null,
    });
    const db = {
      get: async () => all.projects?.[0] ?? null,
      query: rows,
      patch: async (_: string, v: object) => Object.assign(setting, v),
    };
    return { projectId: await (avianis._startScheduledSync as any)._handler({ db }, { userId: "u1" }), setting };
  };

  it("runs for someone who still has access", async () => {
    expect((await start({ projects: [{ _id: "p1", userId: "u1" }] })).projectId).toBe("p1");
    const company = { projects: [{ _id: "p1", userId: "x", companyId: "c1" }], users: [{ role: "user" }] };
    expect((await start({ ...company, companyMemberships: [{ status: "active" }] })).projectId).toBe("p1");
  });

  it("turns itself off, and says so, once access is gone", async () => {
    const company = { projects: [{ _id: "p1", userId: "u1", companyId: "c1" }], users: [{ role: "user" }] };
    for (const tables of [{}, company, { ...company, companyMemberships: [{ status: "suspended" }] }]) {
      const { projectId, setting } = await start(tables);
      expect(projectId).toBeNull();
      expect(setting.avianisAutoSyncProjectId).toBeUndefined();
      expect(setting.avianisLastSyncError).toMatch(/no longer have access/);
    }
  });
});
