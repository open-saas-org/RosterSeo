import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const requireProjectAccessMock = vi.fn();
vi.mock("@/lib/api-utils", () => ({
  withAuth: (handler: (req: NextRequest, ctx: unknown, session: { user: { id: string } }) => Promise<Response>) =>
    (req: NextRequest, ctx: unknown) => handler(req, ctx, { user: { id: "user-1" } }),
  requireProjectAccess: (...args: unknown[]) => requireProjectAccessMock(...args),
}));

const discoverSitemapUrlsMock = vi.fn();
vi.mock("@rosterseo/crawler", () => ({ discoverSitemapUrls: (...args: unknown[]) => discoverSitemapUrlsMock(...args) }));

const getProjectGscContextMock = vi.fn();
vi.mock("@/lib/crawl-status/gsc-connection", () => ({ getProjectGscContext: (...args: unknown[]) => getProjectGscContextMock(...args) }));

vi.mock("@rosterseo/jobs", () => ({ crawlStatusInspectJob: { enqueue: vi.fn() } }));

const withUserContextMock = vi.fn();
vi.mock("@rosterseo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@rosterseo/db")>();
  return { ...actual, withUserContext: (...args: [string, (tx: unknown) => Promise<unknown>]) => withUserContextMock(...args) };
});

const { POST } = await import("./route");

const project = { id: "project-1", organizationId: "org-1", domain: "example.com", gscPropertyId: null, sitemapUrl: null };

function makeCtx() {
  return { params: Promise.resolve({ projectId: "project-1" }) };
}

function postWithBody(body: unknown) {
  return new NextRequest("http://localhost/api/projects/project-1/crawl-status/sync", { method: "POST", body: JSON.stringify(body) });
}

describe("POST /api/projects/[projectId]/crawl-status/sync", () => {
  it("returns 404 when the project isn't accessible", async () => {
    requireProjectAccessMock.mockResolvedValue(null);
    const res = await POST(postWithBody({}), makeCtx());
    expect(res.status).toBe(404);
  });

  it("rejects a non-http(s) sitemap URL before ever discovering anything", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    const res = await POST(postWithBody({ sitemapUrl: "javascript:alert(1)" }), makeCtx());
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBe("invalid_sitemap_url");
    expect(discoverSitemapUrlsMock).not.toHaveBeenCalled();
  });

  it("returns 422 when no page URLs can be found in the sitemap", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    getProjectGscContextMock.mockResolvedValue({ ok: false, reason: "not_connected" });
    discoverSitemapUrlsMock.mockResolvedValue({ entries: [], errors: ["404 fetching /sitemap.xml"], sitemapUrl: null, childSitemaps: [], truncated: false });

    const res = await POST(postWithBody({ startCheck: false }), makeCtx());
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.error).toBe("sitemap_not_found");
  });
});
