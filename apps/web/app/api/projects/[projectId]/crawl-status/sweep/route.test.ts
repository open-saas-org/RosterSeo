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

const enqueueMock = vi.fn();
vi.mock("@rosterseo/jobs", () => ({ crawlStatusInspectJob: { enqueue: (...args: unknown[]) => enqueueMock(...args) } }));

const withUserContextMock = vi.fn();
vi.mock("@rosterseo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@rosterseo/db")>();
  return { ...actual, withUserContext: (...args: [string, (tx: unknown) => Promise<unknown>]) => withUserContextMock(...args) };
});

const { POST, DELETE } = await import("./route");

const project = { id: "project-1", organizationId: "org-1", domain: "example.com", gscPropertyId: "sc-domain:example.com", sitemapUrl: null };

function makeCtx() {
  return { params: Promise.resolve({ projectId: "project-1" }) };
}

function postWithBody(body: unknown = {}) {
  return new NextRequest("http://localhost/api/projects/project-1/crawl-status/sweep", { method: "POST", body: JSON.stringify(body) });
}

function mockState({ activeRun, urlCount }: { activeRun: unknown; urlCount: number }) {
  withUserContextMock.mockImplementation((_userId: string, cb: (tx: unknown) => Promise<unknown>) =>
    cb({
      select: (cols?: { value?: unknown }) => ({
        from: () => ({
          where: () => ({
            orderBy: () => ({ limit: () => Promise.resolve(activeRun ? [activeRun] : []) }),
            // count() query has no .orderBy/.limit chained in the route
            then: (resolve: (v: unknown) => void) => resolve(cols?.value ? [{ value: urlCount }] : []),
          }),
        }),
      }),
      insert: () => ({ values: () => ({ returning: () => Promise.resolve([{ id: "run-1" }]) }) }),
    }),
  );
}

describe("POST /api/projects/[projectId]/crawl-status/sweep", () => {
  it("returns 404 when the project isn't accessible", async () => {
    requireProjectAccessMock.mockResolvedValue(null);
    expect((await POST(postWithBody(), makeCtx())).status).toBe(404);
  });

  it("returns 400 when Google Search Console isn't connected", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    getProjectGscContextMock.mockResolvedValue({ ok: false, reason: "not_connected" });
    const res = await POST(postWithBody(), makeCtx());
    expect(res.status).toBe(400);
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it("returns 409 when a sweep is already running for this project", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    getProjectGscContextMock.mockResolvedValue({ ok: true, accessToken: "tok", propertyId: "sc-domain:example.com" });
    mockState({ activeRun: { id: "run-active", startedAt: new Date() }, urlCount: 10 });

    const res = await POST(postWithBody(), makeCtx());
    expect(res.status).toBe(409);
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it("returns 400 when there are no sitemap URLs to check yet", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    getProjectGscContextMock.mockResolvedValue({ ok: true, accessToken: "tok", propertyId: "sc-domain:example.com" });
    mockState({ activeRun: null, urlCount: 0 });

    const res = await POST(postWithBody(), makeCtx());
    expect(res.status).toBe(400);
  });

  it("enqueues a sweep job when everything checks out", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    getProjectGscContextMock.mockResolvedValue({ ok: true, accessToken: "tok", propertyId: "sc-domain:example.com" });
    mockState({ activeRun: null, urlCount: 50 });

    const res = await POST(postWithBody({ maxChecks: 10 }), makeCtx());
    expect(res.status).toBe(200);
    expect(enqueueMock).toHaveBeenCalledWith(expect.objectContaining({ runId: "run-1", projectId: "project-1", maxChecks: 10 }));
  });
});

describe("DELETE /api/projects/[projectId]/crawl-status/sweep", () => {
  it("returns 404 when the project isn't accessible", async () => {
    requireProjectAccessMock.mockResolvedValue(null);
    const res = await DELETE(new NextRequest("http://localhost/api/projects/project-1/crawl-status/sweep", { method: "DELETE" }), makeCtx());
    expect(res.status).toBe(404);
  });

  it("marks active runs cancelled and returns ok for an accessible project", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    withUserContextMock.mockImplementation((_userId: string, cb: (tx: unknown) => Promise<unknown>) =>
      cb({ update: () => ({ set: () => ({ where: () => Promise.resolve(undefined) }) }) }),
    );
    const res = await DELETE(new NextRequest("http://localhost/api/projects/project-1/crawl-status/sweep", { method: "DELETE" }), makeCtx());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});
