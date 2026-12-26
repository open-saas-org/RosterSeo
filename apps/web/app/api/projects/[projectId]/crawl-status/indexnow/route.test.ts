import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const requireProjectAccessMock = vi.fn();
vi.mock("@/lib/api-utils", () => ({
  withAuth: (handler: (req: NextRequest, ctx: unknown, session: { user: { id: string } }) => Promise<Response>) =>
    (req: NextRequest, ctx: unknown) => handler(req, ctx, { user: { id: "user-1" } }),
  requireProjectAccess: (...args: unknown[]) => requireProjectAccessMock(...args),
}));

const submitUrlsToIndexNowMock = vi.fn();
vi.mock("@rosterseo/indexnow", () => ({
  generateIndexNowKey: () => "generated-key",
  submitUrlsToIndexNow: (...args: unknown[]) => submitUrlsToIndexNowMock(...args),
}));

const withUserContextMock = vi.fn();
vi.mock("@rosterseo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@rosterseo/db")>();
  return { ...actual, withUserContext: (...args: [string, (tx: unknown) => Promise<unknown>]) => withUserContextMock(...args) };
});

const { POST } = await import("./route");

const project = { id: "project-1", organizationId: "org-1", domain: "example.com", indexnowKey: "existing-key" };

function makeCtx() {
  return { params: Promise.resolve({ projectId: "project-1" }) };
}

function postWithBody(body: unknown) {
  return new NextRequest("http://localhost/api/projects/project-1/crawl-status/indexnow", { method: "POST", body: JSON.stringify(body) });
}

describe("POST /api/projects/[projectId]/crawl-status/indexnow", () => {
  it("returns 404 when the project isn't accessible", async () => {
    requireProjectAccessMock.mockResolvedValue(null);
    const res = await POST(postWithBody({ urls: ["https://example.com/a"] }), makeCtx());
    expect(res.status).toBe(404);
  });

  it("returns 400 when no urls are given", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    const res = await POST(postWithBody({ urls: [] }), makeCtx());
    expect(res.status).toBe(400);
  });

  it("returns 400 when the urls don't all share the same host", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    const res = await POST(postWithBody({ urls: ["https://example.com/a", "https://other.com/b"] }), makeCtx());
    expect(res.status).toBe(400);
    expect(submitUrlsToIndexNowMock).not.toHaveBeenCalled();
  });

  it("submits deduped urls to IndexNow using the project's existing key", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    submitUrlsToIndexNowMock.mockResolvedValue(undefined);
    withUserContextMock.mockImplementation((_userId: string, cb: (tx: unknown) => Promise<unknown>) =>
      cb({ update: () => ({ set: () => ({ where: () => Promise.resolve(undefined) }) }) }),
    );

    const res = await POST(postWithBody({ urls: ["https://example.com/a", "https://example.com/a"] }), makeCtx());

    expect(res.status).toBe(200);
    expect(submitUrlsToIndexNowMock).toHaveBeenCalledWith(
      "example.com",
      "existing-key",
      "http://localhost/api/indexnow/existing-key",
      ["https://example.com/a"],
    );
    const json = await res.json();
    expect(json.submitted).toBe(1);
  });

  it("returns 502 when the IndexNow submission itself fails", async () => {
    requireProjectAccessMock.mockResolvedValue(project);
    submitUrlsToIndexNowMock.mockRejectedValue(new Error("network error"));

    const res = await POST(postWithBody({ urls: ["https://example.com/a"] }), makeCtx());
    expect(res.status).toBe(502);
  });
});
