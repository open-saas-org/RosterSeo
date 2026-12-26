import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const requireProjectAccessMock = vi.fn();
vi.mock("@/lib/api-utils", () => ({
  withAuth: (handler: (req: NextRequest, ctx: unknown, session: { user: { id: string } }) => Promise<Response>) =>
    (req: NextRequest, ctx: unknown) => handler(req, ctx, { user: { id: "user-1" } }),
  requireProjectAccess: (...args: unknown[]) => requireProjectAccessMock(...args),
}));

const getProjectGscContextMock = vi.fn();
vi.mock("@/lib/crawl-status/gsc-connection", () => ({ getProjectGscContext: (...args: unknown[]) => getProjectGscContextMock(...args) }));

const inspectSearchConsoleUrlMock = vi.fn();
vi.mock("@rosterseo/google", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@rosterseo/google")>();
  return { ...actual, inspectSearchConsoleUrl: (...args: unknown[]) => inspectSearchConsoleUrlMock(...args) };
});

const withUserContextMock = vi.fn();
vi.mock("@rosterseo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@rosterseo/db")>();
  return { ...actual, withUserContext: (...args: [string, (tx: unknown) => Promise<unknown>]) => withUserContextMock(...args) };
});

const { POST } = await import("./route");
const { GscQuotaExceededError, GoogleReauthRequiredError } = await import("@rosterseo/google");

const project = { id: "project-1", organizationId: "org-1", domain: "example.com", gscPropertyId: "sc-domain:example.com", sitemapUrl: null };
const urlRow = { id: "row-1", projectId: "project-1", url: "https://example.com/a" };

function makeCtx() {
  return { params: Promise.resolve({ projectId: "project-1" }) };
}

function postWithBody(body: unknown) {
  return new NextRequest("http://localhost/api/projects/project-1/crawl-status/inspect", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

function mockRowLookup(row: unknown) {
  withUserContextMock.mockImplementation((_userId: string, cb: (tx: unknown) => Promise<unknown>) =>
    cb({
      select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve(row ? [row] : []) }) }) }),
      update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve([row]) }) }) }),
    }),
  );
}

describe("POST /api/projects/[projectId]/crawl-status/inspect", () => {
  it("returns 404 when the project isn't accessible", async () => {
    requireProjectAccessMock.mockResolvedValue(null);
    const res = await POST(postWithBody({ urlId: "row-1" }), makeCtx());
    expect(res.status).toBe(404);
  });

  it("returns 400 when urlId is missing", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    const res = await POST(postWithBody({}), makeCtx());
    expect(res.status).toBe(400);
  });

  it("returns 404 when the url row doesn't belong to this project", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    mockRowLookup(null);
    const res = await POST(postWithBody({ urlId: "missing" }), makeCtx());
    expect(res.status).toBe(404);
    expect(getProjectGscContextMock).not.toHaveBeenCalled();
  });

  it("returns 400 when Google Search Console isn't connected", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    mockRowLookup(urlRow);
    getProjectGscContextMock.mockResolvedValue({ ok: false, reason: "not_connected" });

    const res = await POST(postWithBody({ urlId: "row-1" }), makeCtx());
    expect(res.status).toBe(400);
    expect(inspectSearchConsoleUrlMock).not.toHaveBeenCalled();
  });

  it("returns 429 when GSC's daily URL inspection quota is exceeded", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    mockRowLookup(urlRow);
    getProjectGscContextMock.mockResolvedValue({ ok: true, accessToken: "tok", propertyId: "sc-domain:example.com" });
    inspectSearchConsoleUrlMock.mockRejectedValue(new GscQuotaExceededError());

    const res = await POST(postWithBody({ urlId: "row-1" }), makeCtx());
    expect(res.status).toBe(429);
  });

  it("returns 401 when Google access was revoked", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    mockRowLookup(urlRow);
    getProjectGscContextMock.mockResolvedValue({ ok: true, accessToken: "tok", propertyId: "sc-domain:example.com" });
    inspectSearchConsoleUrlMock.mockRejectedValue(new GoogleReauthRequiredError());

    const res = await POST(postWithBody({ urlId: "row-1" }), makeCtx());
    expect(res.status).toBe(401);
  });
});
