import { describe, expect, it } from "vitest";
import {
  formatCrawlerLabel,
  formatEnumLabel,
  getCrawlRecommendation,
  hasCanonicalMismatch,
  isUpdatedSinceCrawl,
  summarizeCrawlStatusUrls,
} from "./diagnostics";

const baseRow = {
  url: "https://example.com/pricing",
  status: "indexed" as const,
  verdict: "PASS",
  coverageState: "Submitted and indexed",
  indexingState: "INDEXING_ALLOWED",
  pageFetchState: "SUCCESSFUL",
  robotsTxtState: "ALLOWED",
  sitemapLastmod: null,
  lastCrawledAt: "2026-12-10T10:00:00.000Z",
  googleCanonical: "https://example.com/pricing",
  userCanonical: "https://example.com/pricing",
  lastError: null,
  lastCheckedAt: "2026-12-19T10:00:00.000Z",
};

describe("isUpdatedSinceCrawl", () => {
  it("returns true when sitemap lastmod is meaningfully newer than last crawl", () => {
    expect(isUpdatedSinceCrawl("2026-12-15T10:00:00Z", "2026-12-10T10:00:00Z")).toBe(true);
    expect(isUpdatedSinceCrawl("2026-12-09T10:00:00Z", "2026-12-10T10:00:00Z")).toBe(false);
    expect(isUpdatedSinceCrawl(null, "2026-12-10T10:00:00Z")).toBe(false);
  });
});

describe("hasCanonicalMismatch", () => {
  it("ignores trailing slash and www differences while catching real overrides", () => {
    expect(hasCanonicalMismatch("https://example.com/pricing", "https://www.example.com/pricing/")).toBe(false);
    expect(hasCanonicalMismatch("https://example.com/pricing", "https://example.com/plans")).toBe(true);
    expect(hasCanonicalMismatch("https://example.com/pricing", null)).toBe(false);
  });
});

describe("getCrawlRecommendation", () => {
  it("flags robots.txt blocks as critical", () => {
    const rec = getCrawlRecommendation({
      ...baseRow,
      status: "error",
      robotsTxtState: "DISALLOWED",
    });
    expect(rec.severity).toBe("critical");
    expect(rec.title).toContain("robots.txt");
    expect(rec.needsIndexingAction).toBe(true);
  });

  it("flags noindex directives as critical", () => {
    const rec = getCrawlRecommendation({
      ...baseRow,
      status: "not_indexed",
      indexingState: "BLOCKED_BY_META_TAG",
    });
    expect(rec.severity).toBe("critical");
    expect(rec.title).toContain("noindex");
  });

  it("flags canonical mismatch as warning", () => {
    const rec = getCrawlRecommendation({
      ...baseRow,
      status: "not_indexed",
      googleCanonical: "https://example.com/other",
    });
    expect(rec.severity).toBe("warning");
    expect(rec.title).toContain("canonical");
  });

  it("handles crawled-not-indexed and discovered-not-indexed", () => {
    expect(
      getCrawlRecommendation({
        ...baseRow,
        status: "not_indexed",
        coverageState: "Crawled - currently not indexed",
      }).title,
    ).toBe("Crawled, but not indexed");

    expect(
      getCrawlRecommendation({
        ...baseRow,
        status: "not_indexed",
        coverageState: "Discovered - currently not indexed",
      }).title,
    ).toBe("Discovered, waiting to be crawled");
  });

  it("identifies updated-since-crawl on indexed pages", () => {
    const rec = getCrawlRecommendation({
      ...baseRow,
      sitemapLastmod: "2026-12-18T10:00:00.000Z",
    });
    expect(rec.severity).toBe("info");
    expect(rec.needsIndexingAction).toBe(true);
  });

  it("reports healthy for indexed pages without issues", () => {
    const rec = getCrawlRecommendation(baseRow);
    expect(rec.severity).toBe("healthy");
    expect(rec.needsIndexingAction).toBe(false);
  });
});

describe("summarizeCrawlStatusUrls and label formatters", () => {
  it("computes counts accurately", () => {
    const summary = summarizeCrawlStatusUrls([
      baseRow,
      { ...baseRow, status: "not_indexed", googleCanonical: "https://example.com/other" },
      { ...baseRow, status: "error", sitemapLastmod: "2026-12-18T00:00:00Z" },
      { ...baseRow, status: "unchecked", lastCrawledAt: null },
    ]);
    expect(summary).toEqual({
      total: 4,
      indexed: 1,
      notIndexed: 1,
      error: 1,
      unchecked: 1,
      updatedSinceCrawl: 1,
      canonicalMismatch: 1,
    });
  });

  it("humanizes crawler and enum values", () => {
    expect(formatCrawlerLabel("MOBILE")).toBe("Googlebot Smartphone");
    expect(formatCrawlerLabel("DESKTOP")).toBe("Googlebot Desktop");
    expect(formatEnumLabel("INDEXING_ALLOWED")).toBe("Allowed");
    expect(formatEnumLabel("CUSTOM_STATE")).toBe("Custom state");
  });
});
