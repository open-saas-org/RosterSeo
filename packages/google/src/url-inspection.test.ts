import { describe, expect, it } from "vitest";
import {
  GscQuotaExceededError,
  buildGscInspectUrl,
  classifyInspectionError,
  normalizeInspectionResult,
} from "./url-inspection";

describe("normalizeInspectionResult", () => {
  it("normalizes an indexed PASS result", () => {
    const result = normalizeInspectionResult({
      inspectionResultLink: "https://search.google.com/search-console/inspect?id=abc",
      indexStatusResult: {
        verdict: "PASS",
        coverageState: "Submitted and indexed",
        indexingState: "INDEXING_ALLOWED",
        pageFetchState: "SUCCESSFUL",
        robotsTxtState: "ALLOWED",
        crawledAs: "MOBILE",
        lastCrawlTime: "2026-12-18T12:34:56Z",
        googleCanonical: "https://example.com/pricing",
        userCanonical: "https://example.com/pricing",
        referringUrls: ["https://example.com/"],
        sitemap: ["https://example.com/sitemap.xml"],
      },
      mobileUsabilityResult: {
        verdict: "PASS",
        issues: [],
      },
      richResultsResult: {
        verdict: "PASS",
        detectedItems: [
          {
            richResultType: "Breadcrumbs",
            items: [{ name: "Default", issues: [{ issueMessage: "Missing optional field", severity: "WARNING" }] }],
          },
        ],
      },
    });

    expect(result.indexStatus).toBe("indexed");
    expect(result.coverageState).toBe("Submitted and indexed");
    expect(result.lastCrawlTime?.toISOString()).toBe("2026-12-18T12:34:56.000Z");
    expect(result.crawledAs).toBe("MOBILE");
    expect(result.richResultsItems).toEqual([
      { name: "Breadcrumbs", issues: [{ message: "Missing optional field", severity: "WARNING" }] },
    ]);
  });

  it("maps NEUTRAL verdicts to not_indexed unless fetch state is a hard error", () => {
    const crawledNotIndexed = normalizeInspectionResult({
      indexStatusResult: {
        verdict: "NEUTRAL",
        coverageState: "Crawled - currently not indexed",
        pageFetchState: "SUCCESSFUL",
        lastCrawlTime: "not-a-date",
      },
    });
    expect(crawledNotIndexed.indexStatus).toBe("not_indexed");
    expect(crawledNotIndexed.lastCrawlTime).toBeNull();

    const soft404 = normalizeInspectionResult({
      indexStatusResult: {
        verdict: "NEUTRAL",
        coverageState: "Soft 404",
        pageFetchState: "SOFT_404",
      },
    });
    expect(soft404.indexStatus).toBe("error");
  });

  it("maps FAIL verdicts to error and extracts mobile usability issues", () => {
    const result = normalizeInspectionResult({
      indexStatusResult: {
        verdict: "FAIL",
        coverageState: "Blocked by robots.txt",
        robotsTxtState: "DISALLOWED",
        pageFetchState: "BLOCKED_ROBOTS_TXT",
      },
      mobileUsabilityResult: {
        verdict: "FAIL",
        issues: [{ issueType: "TAP_TARGETS_TOO_CLOSE", message: "Clickable elements too close together" }],
      },
    });

    expect(result.indexStatus).toBe("error");
    expect(result.robotsTxtState).toBe("DISALLOWED");
    expect(result.mobileIssues).toEqual(["Clickable elements too close together"]);
  });

  it("handles undefined inspectionResult gracefully", () => {
    const result = normalizeInspectionResult(undefined);
    expect(result.indexStatus).toBe("not_indexed");
    expect(result.referringUrls).toEqual([]);
    expect(result.richResultsItems).toEqual([]);
  });
});

describe("classifyInspectionError", () => {
  it("throws GscQuotaExceededError for 429 and RESOURCE_EXHAUSTED responses", () => {
    expect(() => classifyInspectionError({ response: { status: 429 } })).toThrow(GscQuotaExceededError);
    expect(() =>
      classifyInspectionError({
        response: {
          status: 403,
          data: { error: { status: "RESOURCE_EXHAUSTED", message: "Quota exceeded for quota metric" } },
        },
      }),
    ).toThrow(GscQuotaExceededError);
    expect(() =>
      classifyInspectionError({
        response: {
          data: { error: { errors: [{ reason: "quotaExceeded" }] } },
        },
      }),
    ).toThrow(GscQuotaExceededError);
  });

  it("rethrows non-quota errors unchanged", () => {
    const err = new Error("URL is not in property");
    expect(() => classifyInspectionError(err)).toThrow(err);
  });
});

describe("buildGscInspectUrl", () => {
  it("encodes both domain and URL-prefix properties", () => {
    expect(buildGscInspectUrl("sc-domain:example.com", "https://example.com/blog/post")).toBe(
      "https://search.google.com/search-console/inspect?resource_id=sc-domain%3Aexample.com&id=https%3A%2F%2Fexample.com%2Fblog%2Fpost",
    );
    expect(buildGscInspectUrl("https://example.com/", "https://example.com/about")).toBe(
      "https://search.google.com/search-console/inspect?resource_id=https%3A%2F%2Fexample.com%2F&id=https%3A%2F%2Fexample.com%2Fabout",
    );
  });
});
