import { describe, expect, it, vi } from "vitest";

// getProjectGscContext is the single gate every crawl-status code path
// goes through before touching Google: OAuth app configured, org has a
// connected GSC account, that account doesn't need reconnecting, and the
// project has a property selected. Each reason should short-circuit
// before ever calling getValidAccessToken.

const isGoogleOAuthConfiguredMock = vi.fn();
vi.mock("@rosterseo/google", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@rosterseo/google")>();
  return { ...actual, isGoogleOAuthConfigured: () => isGoogleOAuthConfiguredMock() };
});

const getValidAccessTokenMock = vi.fn();
vi.mock("@/lib/google-token", () => ({ getValidAccessToken: (...args: unknown[]) => getValidAccessTokenMock(...args) }));

const withUserContextMock = vi.fn();
vi.mock("@rosterseo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@rosterseo/db")>();
  return { ...actual, withUserContext: (...args: [string, (tx: unknown) => Promise<unknown>]) => withUserContextMock(...args) };
});

const { getProjectGscContext } = await import("./gsc-connection");

const gscConnection = {
  id: "conn-1",
  organizationId: "org-1",
  service: "gsc",
  accessToken: "enc-access",
  refreshToken: "enc-refresh",
  expiresAt: new Date(Date.now() + 60_000),
  needsReconnect: false,
  connectedAt: new Date("2026-01-01T00:00:00Z"),
};

function mockConnections(rows: unknown[]) {
  withUserContextMock.mockImplementation((_userId: string, cb: (tx: unknown) => Promise<unknown>) =>
    cb({ select: () => ({ from: () => ({ where: () => Promise.resolve(rows) }) }) }),
  );
}

const project = { organizationId: "org-1", gscPropertyId: "sc-domain:example.com" };

describe("getProjectGscContext", () => {
  it("returns not_configured when the Google OAuth app has no client id/secret", async () => {
    isGoogleOAuthConfiguredMock.mockReturnValue(false);
    expect(await getProjectGscContext("user-1", project)).toEqual({ ok: false, reason: "not_configured" });
    expect(withUserContextMock).not.toHaveBeenCalled();
  });

  it("returns not_connected when the org has no GSC connection row", async () => {
    isGoogleOAuthConfiguredMock.mockReturnValue(true);
    mockConnections([]);
    expect(await getProjectGscContext("user-1", project)).toEqual({ ok: false, reason: "not_connected" });
  });

  it("returns needs_reconnect when the connection's refresh token was revoked", async () => {
    isGoogleOAuthConfiguredMock.mockReturnValue(true);
    mockConnections([{ ...gscConnection, needsReconnect: true }]);
    expect(await getProjectGscContext("user-1", project)).toEqual({ ok: false, reason: "needs_reconnect" });
  });

  it("returns missing_property when the project has no GSC property selected", async () => {
    isGoogleOAuthConfiguredMock.mockReturnValue(true);
    mockConnections([gscConnection]);
    expect(await getProjectGscContext("user-1", { ...project, gscPropertyId: null })).toEqual({
      ok: false,
      reason: "missing_property",
    });
    expect(getValidAccessTokenMock).not.toHaveBeenCalled();
  });

  it("returns ok with a fresh access token when everything is connected", async () => {
    isGoogleOAuthConfiguredMock.mockReturnValue(true);
    mockConnections([gscConnection]);
    getValidAccessTokenMock.mockResolvedValue("fresh-access-token");

    const result = await getProjectGscContext("user-1", project);

    expect(result).toEqual({ ok: true, conn: gscConnection, propertyId: "sc-domain:example.com", accessToken: "fresh-access-token" });
    expect(getValidAccessTokenMock).toHaveBeenCalledWith("user-1", gscConnection);
  });

  it("ignores a connection for a different Google service (e.g. ga4) when looking for gsc", async () => {
    isGoogleOAuthConfiguredMock.mockReturnValue(true);
    mockConnections([{ ...gscConnection, service: "ga4" }]);
    expect(await getProjectGscContext("user-1", project)).toEqual({ ok: false, reason: "not_connected" });
  });
});
