import { describe, expect, it } from "vitest";
import type { PageAnalyzerResult } from "@/components/page-analyzer/analysis";
import {
  computeAuditFlowStages,
  computeCategoryScores,
  computeChecksBreakdown,
  computePageHealthScore,
  computeSerpCompetitorMix,
} from "./page-analyzer-metrics";

function makeReport(overrides?: Partial<PageAnalyzerResult>): PageAnalyzerResult {
  return {
    url: "https://example.com/pricing",
    targetKeyword: "seo tool",
    targetLocation: "United States",
    crawl: {
      url: "https://example.com/pricing",
      statusCode: 200,
      redirectedTo: null,
      title: "SEO Tool Pricing",
      metaDescription: "Simple pricing for our SEO tool.",
      h1Count: 1,
      wordCount: 1200,
      imageCount: 4,
      imagesMissingAlt: 0,
      loadTimeMs: 900,
      canonicalUrl: "https://example.com/pricing",
      noindex: false,
      metaRobots: "index, follow",
      h2Texts: ["Plans", "FAQ"],
      links: ["https://example.com/", "https://example.com/blog"],
      externalLinkCount: 2,
      externalLinks: ["https://google.com", "https://schema.org"],
    },
    coreWebVitals: { lcp: 1.8, cls: 0.04, inp: 120 },
    keywordMetrics: null,
    serpResults: [],
    comparisonRows: [
      {
        id: "target",
        position: 2,
        domain: "example.com",
        url: "https://example.com/pricing",
        title: "SEO Tool Pricing",
        wordCount: 1200,
        h1Count: 1,
        imagesMissingAlt: 0,
        loadTimeMs: 900,
        isTarget: true,
        domainRating: 45,
      },
      {
        id: "c1",
        position: 1,
        domain: "rival.com",
        url: "https://rival.com/pricing",
        title: "Rival",
        wordCount: 1500,
        h1Count: 1,
        imagesMissingAlt: 1,
        loadTimeMs: 1100,
        isTarget: false,
        domainRating: 40,
        strengthTier: "smaller",
      },
      {
        id: "c2",
        position: 3,
        domain: "giant.com",
        url: "https://giant.com/pricing",
        title: "Giant",
        wordCount: 2100,
        h1Count: 1,
        imagesMissingAlt: 0,
        loadTimeMs: 1500,
        isTarget: false,
        domainRating: 90,
        strengthTier: "much-bigger",
      },
    ],
    findings: [],
    keywordUsage: {
      inTitle: true,
      inMetaDescription: true,
      inH1: true,
      inUrl: false,
      occurrencesInBody: 8,
      densityPercent: 1.2,
    },
    generatedAt: "2026-12-20T10:00:00.000Z",
    ...overrides,
  };
}

describe("computePageHealthScore", () => {
  it("returns 100 Good for a clean page", () => {
    expect(computePageHealthScore(makeReport())).toEqual({
      score: 100,
      grade: "Good",
      tone: "success",
    });
  });

  it("deducts by finding severity and assigns grade thresholds", () => {
    const medium = computePageHealthScore(
      makeReport({
        findings: [
          { id: "1", title: "A", description: "", impact: "High", category: "Technical" },
          { id: "2", title: "B", description: "", impact: "Medium", category: "Content" },
          { id: "3", title: "C", description: "", impact: "Low", category: "Structure" },
        ],
      }),
    );
    expect(medium).toEqual({ score: 71, grade: "Medium", tone: "warning" });
  });

  it("returns 0 Poor when page is broken or unreachable", () => {
    const broken = makeReport();
    broken.crawl.statusCode = 500;
    expect(computePageHealthScore(broken)).toEqual({
      score: 0,
      grade: "Poor",
      tone: "destructive",
    });
  });
});

describe("computeCategoryScores", () => {
  it("scores all 4 categories independently and clamps at 0", () => {
    const scores = computeCategoryScores(
      makeReport({
        findings: [
          { id: "1", title: "A", description: "", impact: "High", category: "Technical" },
          { id: "2", title: "B", description: "", impact: "High", category: "Technical" },
          { id: "3", title: "C", description: "", impact: "High", category: "Technical" },
          { id: "4", title: "D", description: "", impact: "High", category: "Technical" },
          { id: "5", title: "E", description: "", impact: "High", category: "Technical" },
          { id: "6", title: "F", description: "", impact: "Medium", category: "Content" },
        ],
      }),
    );
    expect(scores.find((s) => s.category === "Technical")).toMatchObject({ score: 0, issueCount: 5, highCount: 5 });
    expect(scores.find((s) => s.category === "Content")).toMatchObject({ score: 88, issueCount: 1, highCount: 0 });
    expect(scores.find((s) => s.category === "Structure")).toMatchObject({ score: 100, issueCount: 0 });
    expect(scores.find((s) => s.category === "Indexability")).toMatchObject({ score: 100, issueCount: 0 });
  });
});

describe("computeChecksBreakdown", () => {
  it("counts passed, warnings, and errors including keyword checks", () => {
    const report = makeReport();
    report.crawl.title = null;
    report.crawl.metaDescription = null;
    report.crawl.imagesMissingAlt = 2;
    const breakdown = computeChecksBreakdown(report);
    expect(breakdown.total).toBe(10);
    expect(breakdown.errors).toBe(1);
    expect(breakdown.warnings).toBe(2);
    expect(breakdown.passed).toBe(7);
  });
});

describe("computeSerpCompetitorMix", () => {
  it("excludes target row and computes averages accurately", () => {
    const mix = computeSerpCompetitorMix(makeReport().comparisonRows);
    expect(mix.hasCompetitors).toBe(true);
    expect(mix.hasSizing).toBe(true);
    expect(mix.beatable).toBe(1);
    expect(mix.stronger).toBe(1);
    expect(mix.avgWordCount).toBe(1800);
    expect(mix.avgLoadTimeMs).toBe(1300);
    expect(mix.avgDomainRating).toBe(65);
  });
});

describe("computeAuditFlowStages", () => {
  it("produces 5 pipeline stages reflecting real crawl and SERP status", () => {
    const stages = computeAuditFlowStages(makeReport());
    expect(stages).toHaveLength(5);
    expect(stages[0]).toMatchObject({ id: "crawl", status: "pass", metric: "HTTP 200" });
    expect(stages[1]).toMatchObject({ id: "onpage", metric: "3/4 KW hits" });
    expect(stages[2]).toMatchObject({ id: "speed", status: "pass" });
    expect(stages[3]).toMatchObject({ id: "serp", status: "pass", metric: "Rank #2" });
    expect(stages[4]).toMatchObject({ id: "plan", status: "pass", metric: "0 issues" });
  });
});
