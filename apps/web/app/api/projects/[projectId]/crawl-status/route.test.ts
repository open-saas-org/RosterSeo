import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const requireProjectAccessMock = vi.fn();
vi.mock("@/lib/api-utils", () => ({
  withAuth: (handler: (req: NextRequest, ctx: unknown, session: { user: { id: string } }) => Promise<Response>) =>
    (req: NextRequest, ctx: unknown) => handler(req, ctx, { user: { id: "user-1" } }),
  requireProjectAccess: (...args: unknown[]) => requireProjectAccessMock(...args),
}));

const loadCrawlStatusDataMock = vi.fn();
vi.mock("@/lib/crawl-status/load-crawl-status", () => ({ loadCrawlStatusData: (...args: unknown[]) => loadCrawlStatusDataMock(...args) }));

const { GET } = await import("./route");

const project = { id: "project-1", organizationId: "org-1", domain: "example.com", gscPropertyId: null, sitemapUrl: null };

function makeCtx(projectId = "project-1") {
  return { params: Promise.resolve({ projectId }) };
}

describe("GET /api/projects/[projectId]/crawl-status", () => {
  it("returns 404 when the signed-in user doesn't have access to the project", async () => {
    requireProjectAccessMock.mockResolvedValue(null);
    const res = await GET(new NextRequest("http://localhost/api/projects/project-1/crawl-status"), makeCtx());
    expect(res.status).toBe(404);
    expect(loadCrawlStatusDataMock).not.toHaveBeenCalled();
  });

  it("loads crawl status data for an accessible project, passing includeSitemaps through", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    loadCrawlStatusDataMock.mockResolvedValue({ sitemapUrl: null, gscPropertyId: null, urls: [], latestRun: null, gscSitemaps: [], summary: { total: 0 } });

    const res = await GET(new NextRequest("http://localhost/api/projects/project-1/crawl-status?includeSitemaps=1"), makeCtx());

    expect(res.status).toBe(200);
    expect(loadCrawlStatusDataMock).toHaveBeenCalledWith("user-1", project, { includeSitemaps: true });
  });
});
