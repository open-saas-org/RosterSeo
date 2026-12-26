import { describe, expect, it, vi } from "vitest";

// crawl-status-runner.ts is pure control flow over Postgres (via
// withUserContext) and Google's URL Inspection API - no business logic
// worth unit-testing without those two boundaries mocked. These tests
// fake the drizzle query builder (a chainable, thenable stub keyed by
// table reference) and the Google client, and exercise the sweep's
// control flow: candidate selection (unchecked-first, then stale,
// capped at maxChecks), quota-pause, reauth failure, mid-run
// cancellation, and per-item error isolation.

const inspectMock = vi.fn();
const refreshMock = vi.fn();

vi.mock("@rosterseo/google", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@rosterseo/google")>();
  return {
    ...actual,
    inspectSearchConsoleUrl: (...args: unknown[]) => inspectMock(...args),
    refreshAccessToken: (...args: unknown[]) => refreshMock(...args),
  };
});

const withUserContextMock = vi.fn();

vi.mock("@rosterseo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@rosterseo/db")>();
  return {
    ...actual,
    withUserContext: (...args: [string, (tx: unknown) => Promise<unknown>]) => withUserContextMock(...args),
  };
});

const { runCrawlStatusSweep } = await import("./crawl-status-runner");
const { crawlStatusRuns, crawlStatusUrls, googleConnections, projects } = await import("@rosterseo/db");
const { GscQuotaExceededError, GoogleReauthRequiredError } = await import("@rosterseo/google");

type SelectResolver = unknown[] | (() => unknown[]);

function createFakeTx(selectResultsByTable: Map<unknown, SelectResolver>) {
  const updateCalls: Array<{ table: unknown; values: Record<string, unknown> }> = [];

  const tx = {
    select: vi.fn(() => ({
      from: (table: unknown) => {
        const chain = {
          where: () => chain,
          orderBy: () => chain,
          limit: () => chain,
          then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) => {
            try {
              const resolver = selectResultsByTable.get(table);
              resolve(typeof resolver === "function" ? resolver() : (resolver ?? []));
            } catch (err) {
              reject(err);
            }
          },
        };
        return chain;
      },
    })),
    update: vi.fn((table: unknown) => ({
      set: (values: Record<string, unknown>) => {
        updateCalls.push({ table, values });
        return { where: () => Promise.resolve(undefined) };
      },
    })),
  };

  withUserContextMock.mockImplementation((_userId: string, cb: (tx: unknown) => Promise<unknown>) => cb(tx));
  return { tx, updateCalls };
}

const baseProject = { id: "project-1", organizationId: "org-1", domain: "example.com", gscPropertyId: "sc-domain:example.com" };
const baseConnection = {
  id: "conn-1",
  organizationId: "org-1",
  service: "gsc",
  accessToken: "access-token",
  refreshToken: "refresh-token",
  expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  needsReconnect: false,
  connectedAt: new Date(),
};

function row(id: string, url: string, lastCheckedAt: Date | null) {
  return { id, url, lastCheckedAt, createdAt: new Date("2026-01-01T00:00:00Z") };
}

function runCallsFor(updateCalls: Array<{ table: unknown; values: Record<string, unknown> }>) {
  return updateCalls.filter((c) => c.table === crawlStatusRuns).map((c) => c.values);
}

const basePayload = { runId: "run-1", projectId: "project-1", userId: "user-1", maxChecks: 200, staleAfterDays: 7 };
const successSummary = {
  indexStatus: "indexed",
  verdict: "PASS",
  coverageState: "Submitted and indexed",
  indexingState: "INDEXING_ALLOWED",
  pageFetchState: "SUCCESSFUL",
  robotsTxtState: "ALLOWED",
  crawledAs: "DESKTOP",
  lastCrawlTime: new Date(),
  googleCanonical: "https://example.com/a",
  userCanonical: "https://example.com/a",
  referringUrls: [],
  sitemaps: [],
  inspectionResultLink: "https://search.google.com/x",
  mobileVerdict: "PASS",
  mobileIssues: [],
  richResultsVerdict: "PASS",
  richResultsItems: [],
};

describe("runCrawlStatusSweep setup failures", () => {
  it("marks the run failed when the project no longer exists", async () => {
    const { updateCalls } = createFakeTx(new Map<unknown, SelectResolver>([[projects, []]]));
    await runCrawlStatusSweep(basePayload);
    expect(runCallsFor(updateCalls)).toEqual([{ status: "failed", errorMessage: "Project not found.", completedAt: expect.any(Date) }]);
    expect(inspectMock).not.toHaveBeenCalled();
  });

  it("marks the run failed when there is no GSC connection", async () => {
    const { updateCalls } = createFakeTx(
      new Map<unknown, SelectResolver>([
        [projects, [baseProject]],
        [googleConnections, []],
      ]),
    );
    await runCrawlStatusSweep(basePayload);
    expect(runCallsFor(updateCalls)[0]).toMatchObject({ status: "failed", errorMessage: expect.stringContaining("not connected") });
  });

  it("marks the run failed when the connection needs reconnecting", async () => {
    const { updateCalls } = createFakeTx(
      new Map<unknown, SelectResolver>([
        [projects, [baseProject]],
        [googleConnections, [{ ...baseConnection, needsReconnect: true }]],
      ]),
    );
    await runCrawlStatusSweep(basePayload);
    expect(runCallsFor(updateCalls)[0]).toMatchObject({ status: "failed", errorMessage: expect.stringContaining("not connected") });
  });

  it("marks the run failed when no GSC property is selected", async () => {
    const { updateCalls } = createFakeTx(
      new Map<unknown, SelectResolver>([
        [projects, [{ ...baseProject, gscPropertyId: null }]],
        [googleConnections, [baseConnection]],
      ]),
    );
    await runCrawlStatusSweep(basePayload);
    expect(runCallsFor(updateCalls)[0]).toMatchObject({ status: "failed", errorMessage: expect.stringContaining("property") });
  });
});

describe("runCrawlStatusSweep candidate selection", () => {
  it("completes immediately with no inspection calls when nothing is unchecked or stale", async () => {
    const fresh = row("u1", "https://example.com/fresh", new Date());
    const { updateCalls } = createFakeTx(
      new Map<unknown, SelectResolver>([
        [projects, [baseProject]],
        [googleConnections, [baseConnection]],
        [crawlStatusUrls, [fresh]],
      ]),
    );
    await runCrawlStatusSweep(basePayload);
    expect(inspectMock).not.toHaveBeenCalled();
    expect(runCallsFor(updateCalls).at(-1)).toMatchObject({ status: "completed" });
  });

  it("prioritizes unchecked URLs, then oldest-stale, capped at maxChecks", async () => {
    const unchecked = row("u1", "https://example.com/unchecked", null);
    const oldStale = row("u2", "https://example.com/old-stale", new Date("2025-01-01T00:00:00Z"));
    const newerStale = row("u3", "https://example.com/newer-stale", new Date("2026-06-01T00:00:00Z"));
    const freshRow = row("u4", "https://example.com/fresh", new Date());

    createFakeTx(
      new Map<unknown, SelectResolver>([
        [projects, [baseProject]],
        [googleConnections, [baseConnection]],
        [crawlStatusUrls, [freshRow, newerStale, oldStale, unchecked]],
      ]),
    );
    inspectMock.mockResolvedValue(successSummary);

    await runCrawlStatusSweep({ ...basePayload, maxChecks: 2, staleAfterDays: 7 });

    expect(inspectMock).toHaveBeenCalledTimes(2);
    const inspectedUrls = inspectMock.mock.calls.map((c) => c[2]);
    expect(inspectedUrls).toEqual(["https://example.com/unchecked", "https://example.com/old-stale"]);
  });
});

describe("runCrawlStatusSweep inspection outcomes", () => {
  it("inspects every candidate and completes on the happy path", async () => {
    const u1 = row("u1", "https://example.com/a", null);
    const u2 = row("u2", "https://example.com/b", null);
    const { updateCalls } = createFakeTx(
      new Map<unknown, SelectResolver>([
        [projects, [baseProject]],
        [googleConnections, [baseConnection]],
        [crawlStatusUrls, [u1, u2]],
      ]),
    );
    inspectMock.mockResolvedValue(successSummary);

    await runCrawlStatusSweep(basePayload);

    expect(inspectMock).toHaveBeenCalledTimes(2);
    const urlRowUpdates = updateCalls.filter((c) => c.table === crawlStatusUrls);
    expect(urlRowUpdates).toHaveLength(2);
    expect(urlRowUpdates[0]!.values).toMatchObject({ status: "indexed", lastError: null });
    expect(runCallsFor(updateCalls).at(-1)).toMatchObject({ status: "completed" });
  });

  it("pauses the run with a quota message when GSC's daily quota is exceeded", async () => {
    const u1 = row("u1", "https://example.com/a", null);
    const u2 = row("u2", "https://example.com/b", null);
    inspectMock.mockRejectedValue(new GscQuotaExceededError("quota exceeded"));

    const { updateCalls } = createFakeTx(
      new Map<unknown, SelectResolver>([
        [projects, [baseProject]],
        [googleConnections, [baseConnection]],
        [crawlStatusUrls, [u1, u2]],
      ]),
    );
    await runCrawlStatusSweep(basePayload);

    expect(runCallsFor(updateCalls).at(-1)).toMatchObject({ status: "quota_paused", errorMessage: expect.stringContaining("quota") });
  });

  it("fails the run and asks for reconnect when Google access was revoked", async () => {
    const u1 = row("u1", "https://example.com/a", null);
    const { updateCalls } = createFakeTx(
      new Map<unknown, SelectResolver>([
        [projects, [baseProject]],
        [googleConnections, [baseConnection]],
        [crawlStatusUrls, [u1]],
      ]),
    );
    inspectMock.mockRejectedValue(new GoogleReauthRequiredError());

    await runCrawlStatusSweep(basePayload);

    expect(runCallsFor(updateCalls).at(-1)).toMatchObject({ status: "failed", errorMessage: expect.stringContaining("Reconnect") });
  });

  it("records a per-URL error and keeps checking the rest of the candidates", async () => {
    const u1 = row("u1", "https://example.com/a", null);
    const u2 = row("u2", "https://example.com/b", null);
    const { updateCalls } = createFakeTx(
      new Map<unknown, SelectResolver>([
        [projects, [baseProject]],
        [googleConnections, [baseConnection]],
        [crawlStatusUrls, [u1, u2]],
      ]),
    );
    inspectMock.mockRejectedValueOnce(new Error("temporary network blip")).mockResolvedValueOnce(successSummary);

    await runCrawlStatusSweep(basePayload);

    expect(inspectMock).toHaveBeenCalledTimes(2);
    const urlRowUpdates = updateCalls.filter((c) => c.table === crawlStatusUrls);
    expect(urlRowUpdates.some((c) => typeof c.values.lastError === "string" && c.values.lastError.includes("network blip"))).toBe(true);
    expect(runCallsFor(updateCalls).at(-1)).toMatchObject({ status: "completed" });
  });

  it("stops early without finishing every candidate when the run is cancelled mid-sweep", async () => {
    const rows = Array.from({ length: 5 }, (_, i) => row(`u${i}`, `https://example.com/${i}`, null));
    const { updateCalls } = createFakeTx(
      new Map<unknown, SelectResolver>([
        [projects, [baseProject]],
        [googleConnections, [baseConnection]],
        [crawlStatusUrls, rows],
        [crawlStatusRuns, [{ status: "cancelled" }]],
      ]),
    );
    inspectMock.mockResolvedValue(successSummary);

    await runCrawlStatusSweep({ ...basePayload, maxChecks: 5 });

    expect(inspectMock.mock.calls.length).toBeLessThan(5);
    expect(runCallsFor(updateCalls).at(-1)).not.toMatchObject({ status: "completed" });
    expect(runCallsFor(updateCalls).at(-1)).not.toMatchObject({ status: "failed" });
  }, 10_000);
});
