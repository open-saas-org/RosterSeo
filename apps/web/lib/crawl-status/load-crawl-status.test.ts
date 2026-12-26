import { describe, expect, it, vi } from "vitest";

// loadCrawlStatusData reads the crawl-status cache and joins it against
// the latest Site Audit run by normalized URL path - no network/GSC calls
// unless includeSitemaps is requested, and even then it must never fail
// the whole page load if sitemaps.list errors (see its own comment).

const listSearchConsoleSitemapsMock = vi.fn();
vi.mock("@rosterseo/google", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@rosterseo/google")>();
  return { ...actual, listSearchConsoleSitemaps: (...args: unknown[]) => listSearchConsoleSitemapsMock(...args) };
});

const getProjectGscContextMock = vi.fn();
vi.mock("./gsc-connection", () => ({ getProjectGscContext: (...args: unknown[]) => getProjectGscContextMock(...args) }));

const withUserContextMock = vi.fn();
vi.mock("@rosterseo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@rosterseo/db")>();
  return { ...actual, withUserContext: (...args: [string, (tx: unknown) => Promise<unknown>]) => withUserContextMock(...args) };
});

const { loadCrawlStatusData, serializeCrawlStatusUrl, serializeCrawlStatusRun } = await import("./load-crawl-status");
const { crawlStatusRuns, crawlStatusUrls, siteAuditIssues, siteAuditPages, siteAudits } = await import("@rosterseo/db");

const project = { id: "project-1", organizationId: "org-1", domain: "example.com", gscPropertyId: "sc-domain:example.com", sitemapUrl: null };

function urlRow(overrides: Partial<typeof crawlStatusUrls.$inferSelect> = {}) {
  return {
    id: "row-1",
    projectId: "project-1",
    url: "https://example.com/pricing",
    sourceSitemap: null,
    sitemapLastmod: null,
    status: "indexed",
    verdict: null,
    coverageState: null,
    indexingState: null,
    pageFetchState: null,
    robotsTxtState: null,
    crawledAs: null,
    lastCrawledAt: null,
    googleCanonical: null,
    userCanonical: null,
    referringUrls: null,
    sitemaps: null,
    inspectionResultLink: null,
    mobileVerdict: null,
    mobileIssues: null,
    richResultsVerdict: null,
    richResultsItems: null,
    lastError: null,
    lastCheckedAt: null,
    indexNowSubmittedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as typeof crawlStatusUrls.$inferSelect;
}

function setupTx(options: {
  urlRows: unknown[];
  runRows?: unknown[];
  auditRows?: unknown[];
  pageRows?: unknown[];
  issueRows?: unknown[];
}) {
  const resultsByTable = new Map<unknown, unknown[]>([
    [crawlStatusUrls, options.urlRows],
    [crawlStatusRuns, options.runRows ?? []],
    [siteAudits, options.auditRows ?? []],
    [siteAuditPages, options.pageRows ?? []],
    [siteAuditIssues, options.issueRows ?? []],
  ]);

  const tx = {
    select: vi.fn(() => ({
      from: (table: unknown) => {
        const chain = {
          where: () => chain,
          orderBy: () => chain,
          limit: () => chain,
          then: (resolve: (v: unknown) => void) => resolve(resultsByTable.get(table) ?? []),
        };
        return chain;
      },
    })),
  };
  withUserContextMock.mockImplementation((_userId: string, cb: (tx: unknown) => Promise<unknown>) => cb(tx));
}

describe("serializeCrawlStatusUrl", () => {
  it("falls back an unrecognized status to unchecked and defaults null arrays to []", () => {
    const serialized = serializeCrawlStatusUrl(urlRow({ status: "bogus", referringUrls: null, sitemaps: null }));
    expect(serialized.status).toBe("unchecked");
    expect(serialized.referringUrls).toEqual([]);
    expect(serialized.sitemaps).toEqual([]);
  });

  it("serializes dates to ISO strings and passes through a known status", () => {
    const checkedAt = new Date("2026-12-01T00:00:00.000Z");
    const serialized = serializeCrawlStatusUrl(urlRow({ status: "not_indexed", lastCheckedAt: checkedAt }));
    expect(serialized.status).toBe("not_indexed");
    expect(serialized.lastCheckedAt).toBe("2026-12-01T00:00:00.000Z");
  });

  it("attaches the audit page context when one is passed in", () => {
    const auditPage = { auditId: "a1", pageId: "p1", statusCode: 200, title: "Pricing", wordCount: 500, metaRobots: null, canonicalUrl: null, issueCount: 2 };
    expect(serializeCrawlStatusUrl(urlRow(), auditPage).auditPage).toBe(auditPage);
  });
});

describe("serializeCrawlStatusRun", () => {
  it("serializes timestamps and passes completedAt through as null when still running", () => {
    const run = {
      id: "run-1",
      status: "running",
      sitemapUrl: "https://example.com/sitemap.xml",
      urlsTotal: 10,
      urlsChecked: 3,
      urlsSkipped: 0,
      budgetLimit: 200,
      errorMessage: null,
      startedAt: new Date("2026-12-20T00:00:00.000Z"),
      completedAt: null,
    } as unknown as typeof crawlStatusRuns.$inferSelect;
    expect(serializeCrawlStatusRun(run)).toMatchObject({ startedAt: "2026-12-20T00:00:00.000Z", completedAt: null, status: "running" });
  });
});

describe("loadCrawlStatusData", () => {
  it("joins cached URLs with the latest site audit's page and issue counts by normalized path", async () => {
    setupTx({
      urlRows: [urlRow({ url: "https://example.com/pricing/" })],
      auditRows: [{ id: "audit-1" }],
      pageRows: [{ id: "page-1", url: "https://example.com/pricing", statusCode: 200, title: "Pricing", wordCount: 400, metaRobots: null, canonicalUrl: null }],
      issueRows: [{ url: "https://example.com/pricing" }, { url: "https://example.com/pricing" }, { url: "https://example.com/other" }],
    });

    const data = await loadCrawlStatusData("user-1", project);

    expect(data.urls).toHaveLength(1);
    expect(data.urls[0]!.auditPage).toMatchObject({ pageId: "page-1", issueCount: 2 });
    expect(data.summary.total).toBe(1);
    expect(getProjectGscContextMock).not.toHaveBeenCalled();
  });

  it("leaves auditPage null when there is no site audit yet", async () => {
    setupTx({ urlRows: [urlRow()] });
    const data = await loadCrawlStatusData("user-1", project);
    expect(data.urls[0]!.auditPage).toBeNull();
  });

  it("fetches GSC sitemaps only when includeSitemaps is requested and the connection is ok", async () => {
    setupTx({ urlRows: [] });
    getProjectGscContextMock.mockResolvedValue({ ok: true, accessToken: "token", propertyId: "sc-domain:example.com" });
    listSearchConsoleSitemapsMock.mockResolvedValue([{ path: "https://example.com/sitemap.xml", lastSubmitted: null, isPending: false, warnings: 0, errors: 0 }]);

    const data = await loadCrawlStatusData("user-1", project, { includeSitemaps: true });

    expect(getProjectGscContextMock).toHaveBeenCalledWith("user-1", project);
    expect(data.gscSitemaps).toHaveLength(1);
  });

  it("returns an empty sitemap list without throwing when the GSC connection isn't ready", async () => {
    setupTx({ urlRows: [] });
    getProjectGscContextMock.mockResolvedValue({ ok: false, reason: "not_connected" });

    const data = await loadCrawlStatusData("user-1", project, { includeSitemaps: true });
    expect(data.gscSitemaps).toEqual([]);
    expect(listSearchConsoleSitemapsMock).not.toHaveBeenCalled();
  });

  it("swallows a sitemaps.list failure rather than failing the whole page load", async () => {
    setupTx({ urlRows: [urlRow()] });
    getProjectGscContextMock.mockRejectedValue(new Error("network down"));

    const data = await loadCrawlStatusData("user-1", project, { includeSitemaps: true });
    expect(data.gscSitemaps).toEqual([]);
    expect(data.urls).toHaveLength(1);
  });
});
