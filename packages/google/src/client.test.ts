import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  GOOGLE_SUITE_SCOPES,
  GOOGLE_SUITE_SERVICES,
  decodeState,
  encodeState,
  getGoogleAuthUrl,
  resolveGrantedSuiteServices,
} from "./client";

describe("Google OAuth state encoding", () => {
  it("round-trips 'all' and all individual services", () => {
    const targets = ["all", "gsc", "ga4", "gbp", "merchant", "gmail"] as const;
    for (const service of targets) {
      const encoded = encodeState({ projectId: "proj-123", service });
      expect(decodeState(encoded)).toEqual({ projectId: "proj-123", service });
    }
  });

  it("rejects invalid OAuth state targets", () => {
    const raw = Buffer.from(JSON.stringify({ projectId: "proj-123", service: "invalid" })).toString("base64url");
    expect(() => decodeState(raw)).toThrow("Invalid OAuth state payload");
  });
});

describe("getGoogleAuthUrl", () => {
  const originalId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const originalSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;

  beforeEach(() => {
    process.env.GOOGLE_OAUTH_CLIENT_ID = "test-client-id";
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = "test-client-secret";
  });

  afterEach(() => {
    if (originalId === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    else process.env.GOOGLE_OAUTH_CLIENT_ID = originalId;
    if (originalSecret === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    else process.env.GOOGLE_OAUTH_CLIENT_SECRET = originalSecret;
  });

  it("requests all 4 suite scopes and include_granted_scopes=true for 'all', 'gsc', and 'ga4'", () => {
    for (const target of ["all", "gsc", "ga4"] as const) {
      const url = new URL(getGoogleAuthUrl("proj-123", target));
      const scopeParam = url.searchParams.get("scope") ?? "";
      const scopes = scopeParam.split(/\s+/);
      for (const suiteScope of GOOGLE_SUITE_SCOPES) {
        expect(scopes).toContain(suiteScope);
      }
      expect(url.searchParams.get("include_granted_scopes")).toBe("true");
      expect(url.searchParams.get("access_type")).toBe("offline");
      expect(url.searchParams.get("prompt")).toBe("consent");
    }
  });

  it("requests only gmail scopes when service is 'gmail'", () => {
    const url = new URL(getGoogleAuthUrl("proj-123", "gmail"));
    const scopes = (url.searchParams.get("scope") ?? "").split(/\s+/);
    expect(scopes).toContain("https://www.googleapis.com/auth/gmail.send");
    expect(scopes).toContain("https://www.googleapis.com/auth/userinfo.email");
    for (const suiteScope of GOOGLE_SUITE_SCOPES) {
      expect(scopes).not.toContain(suiteScope);
    }
  });
});

describe("resolveGrantedSuiteServices", () => {
  it("returns all 4 suite services when all 4 scopes are granted", () => {
    expect(resolveGrantedSuiteServices(GOOGLE_SUITE_SCOPES, "all")).toEqual([...GOOGLE_SUITE_SERVICES]);
  });

  it("returns only the subset of suite services whose scopes were granted", () => {
    const partial = [
      "https://www.googleapis.com/auth/webmasters.readonly",
      "https://www.googleapis.com/auth/analytics.readonly",
    ];
    expect(resolveGrantedSuiteServices(partial, "all")).toEqual(["gsc", "ga4"]);
  });

  it("returns empty array when no suite scopes were granted", () => {
    expect(resolveGrantedSuiteServices([], "all")).toEqual([]);
  });

  it("falls back to requested target when grantedScopes is undefined", () => {
    expect(resolveGrantedSuiteServices(undefined, "all")).toEqual([...GOOGLE_SUITE_SERVICES]);
    expect(resolveGrantedSuiteServices(undefined, "gsc")).toEqual(["gsc"]);
  });
});
