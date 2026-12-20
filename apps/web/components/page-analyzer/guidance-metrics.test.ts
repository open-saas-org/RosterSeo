import { describe, expect, it } from "vitest";
import type { KeywordMetrics } from "@rosterseo/dataforseo";
import {
  buildPlaybookActions,
  computeTrendDeltaPercent,
  formatPlaybookMarkdown,
  isQuickWinKeyword,
  scoreKeywordOpportunity,
  summarizePlaybookPriorities,
} from "./guidance-metrics";

const sampleKw: KeywordMetrics = {
  keyword: "seo checklist",
  searchVolume: 2400,
  difficulty: 28,
  cpc: 3.5,
  competition: 0.4,
  trend: [1000, 1100, 1200, 1400, 1500, 1600],
  intent: "informational",
};

describe("buildPlaybookActions", () => {
  it("merges SEO and AI tracks and sorts high -> medium -> low", () => {
    const actions = buildPlaybookActions({
      rankingRecommendations: [
        { title: "Low SEO", why: "w1", priority: "low" },
        { title: "High SEO", why: "w2", priority: "high" },
      ],
      aiVisibilityRecommendations: [
        { title: "Med AI", why: "w3", priority: "medium" },
        { title: "High AI", why: "w4", priority: "high" },
      ],
      keywordOpportunities: [],
      suggestedPrompts: [],
    });

    expect(actions.map((a) => a.title)).toEqual(["High AI", "High SEO", "Med AI", "Low SEO"]);
    expect(actions.map((a) => a.id)).toEqual(["ai-1", "seo-1", "ai-0", "seo-0"]);
  });
});

describe("summarizePlaybookPriorities", () => {
  it("counts totals by priority and track", () => {
    const summary = summarizePlaybookPriorities([
      { id: "seo-0", track: "seo", title: "A", why: "", priority: "high" },
      { id: "seo-1", track: "seo", title: "B", why: "", priority: "medium" },
      { id: "ai-0", track: "ai", title: "C", why: "", priority: "high" },
      { id: "ai-1", track: "ai", title: "D", why: "", priority: "low" },
    ]);

    expect(summary).toEqual({
      total: 4,
      high: 2,
      medium: 1,
      low: 1,
      seoCount: 2,
      aiCount: 2,
    });
  });
});

describe("keyword helpers", () => {
  it("scores and identifies quick win keywords", () => {
    expect(scoreKeywordOpportunity(sampleKw)).toBe(1728);
    expect(isQuickWinKeyword(sampleKw)).toBe(true);
    expect(isQuickWinKeyword({ ...sampleKw, difficulty: 65 })).toBe(false);
    expect(isQuickWinKeyword({ ...sampleKw, searchVolume: 0 })).toBe(false);
  });

  it("computes trend delta across 6+ months and returns null otherwise", () => {
    expect(computeTrendDeltaPercent([100, 100, 100, 150, 150, 150])).toBe(50);
    expect(computeTrendDeltaPercent([200, 200, 200, 100, 100, 100])).toBe(-50);
    expect(computeTrendDeltaPercent([100, 200, 300])).toBeNull();
    expect(computeTrendDeltaPercent([0, 0, 0, 100, 100, 100])).toBeNull();
  });
});

describe("formatPlaybookMarkdown", () => {
  it("formats checked and unchecked markdown checklist grouped by track", () => {
    const md = formatPlaybookMarkdown(
      [
        { id: "seo-0", track: "seo", title: "Add FAQ schema", why: "Boosts rich snippets", priority: "high" },
        { id: "ai-0", track: "ai", title: "Add clear definition", why: "Easier to cite", priority: "medium" },
      ],
      new Set(["seo-0"]),
    );

    expect(md).toContain("## Rank higher on Google");
    expect(md).toContain("- [x] **[HIGH]** Add FAQ schema");
    expect(md).toContain("## Get surfaced in AI answers");
    expect(md).toContain("- [ ] **[MEDIUM]** Add clear definition");
  });
});
