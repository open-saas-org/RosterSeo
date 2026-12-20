import type {
  CompetitorComparisonRow,
  FindingCategory,
  FindingImpact,
  PageAnalyzerResult,
} from "@/components/page-analyzer/analysis";

export type HealthGrade = "Good" | "Medium" | "Poor";
export type HealthTone = "success" | "warning" | "destructive";

export interface PageHealthScore {
  score: number;
  grade: HealthGrade;
  tone: HealthTone;
}

export interface CategoryScore {
  category: FindingCategory;
  shortLabel: string;
  score: number;
  issueCount: number;
  highCount: number;
}

export interface CheckItem {
  label: string;
  status: "pass" | "warning" | "error";
}

export interface ChecksBreakdown {
  passed: number;
  warnings: number;
  errors: number;
  total: number;
  items: CheckItem[];
}

export interface SerpCompetitorMix {
  hasCompetitors: boolean;
  hasSizing: boolean;
  beatable: number;
  stronger: number;
  unknown: number;
  avgWordCount: number;
  avgLoadTimeMs: number;
  avgDomainRating: number | null;
  targetRow: CompetitorComparisonRow | undefined;
}

export interface AuditFlowStage {
  id: "crawl" | "onpage" | "speed" | "serp" | "plan";
  step: number;
  title: string;
  status: "pass" | "warning" | "error";
  metric: string;
  detail: string;
  targetTab: "overview" | "onpage" | "competitors" | "ai";
}

const IMPACT_DEDUCTIONS: Record<FindingImpact, number> = {
  High: 18,
  Medium: 8,
  Low: 3,
};

const CATEGORY_DEDUCTIONS: Record<FindingImpact, number> = {
  High: 25,
  Medium: 12,
  Low: 5,
};

const CATEGORY_META: Array<{ category: FindingCategory; shortLabel: string }> = [
  { category: "Technical", shortLabel: "Tech" },
  { category: "Content", shortLabel: "Content" },
  { category: "Structure", shortLabel: "Struct" },
  { category: "Indexability", shortLabel: "Index" },
];

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function isSelfCanonical(url: string, canonicalUrl: string | null): boolean {
  if (!canonicalUrl) return true;
  try {
    const a = new URL(url);
    const b = new URL(canonicalUrl);
    const norm = (u: URL) =>
      `${u.hostname.replace(/^www\./i, "").toLowerCase()}${u.pathname.replace(/\/+$/, "") || "/"}`;
    return norm(a) === norm(b);
  } catch {
    return url.replace(/\/+$/, "").toLowerCase() === canonicalUrl.replace(/\/+$/, "").toLowerCase();
  }
}

export function computePageHealthScore(report: PageAnalyzerResult): PageHealthScore {
  const { statusCode } = report.crawl;
  if (statusCode === 0 || statusCode >= 400) {
    return { score: 0, grade: "Poor", tone: "destructive" };
  }

  let score = 100;
  for (const finding of report.findings) {
    score -= IMPACT_DEDUCTIONS[finding.impact] ?? 0;
  }

  const clamped = clampScore(score);
  if (clamped >= 80) return { score: clamped, grade: "Good", tone: "success" };
  if (clamped >= 50) return { score: clamped, grade: "Medium", tone: "warning" };
  return { score: clamped, grade: "Poor", tone: "destructive" };
}

export function computeCategoryScores(report: PageAnalyzerResult): CategoryScore[] {
  return CATEGORY_META.map(({ category, shortLabel }) => {
    const matching = report.findings.filter((f) => f.category === category);
    let score = 100;
    let highCount = 0;
    for (const f of matching) {
      score -= CATEGORY_DEDUCTIONS[f.impact] ?? 0;
      if (f.impact === "High") highCount += 1;
    }
    return {
      category,
      shortLabel,
      score: clampScore(score),
      issueCount: matching.length,
      highCount,
    };
  });
}

export function computeChecksBreakdown(report: PageAnalyzerResult): ChecksBreakdown {
  const { crawl, keywordUsage } = report;
  const items: CheckItem[] = [
    {
      label: "HTTP reachable",
      status: crawl.statusCode > 0 && crawl.statusCode < 400 ? "pass" : "error",
    },
    {
      label: "Indexable",
      status: !crawl.noindex ? "pass" : "error",
    },
    {
      label: "Self-canonical",
      status: isSelfCanonical(crawl.url, crawl.canonicalUrl) ? "pass" : "warning",
    },
    {
      label: "Title tag",
      status: crawl.title ? "pass" : "error",
    },
    {
      label: "Meta description",
      status: crawl.metaDescription ? "pass" : "warning",
    },
    {
      label: "Single H1",
      status: crawl.h1Count === 1 ? "pass" : crawl.h1Count === 0 ? "error" : "warning",
    },
    {
      label: "Load speed ≤ 2.5s",
      status: crawl.loadTimeMs <= 2500 ? "pass" : "warning",
    },
    {
      label: "Image alt text",
      status: crawl.imageCount === 0 || crawl.imagesMissingAlt === 0 ? "pass" : "warning",
    },
  ];

  if (keywordUsage) {
    items.push(
      {
        label: "Keyword in title",
        status: keywordUsage.inTitle ? "pass" : "warning",
      },
      {
        label: "Keyword in H1",
        status: keywordUsage.inH1 ? "pass" : "warning",
      },
    );
  }

  let passed = 0;
  let warnings = 0;
  let errors = 0;
  for (const item of items) {
    if (item.status === "pass") passed += 1;
    else if (item.status === "warning") warnings += 1;
    else errors += 1;
  }

  return {
    passed,
    warnings,
    errors,
    total: items.length,
    items,
  };
}

export function computeSerpCompetitorMix(rows: CompetitorComparisonRow[]): SerpCompetitorMix {
  const targetRow = rows.find((r) => r.isTarget);
  const competitors = rows.filter((r) => !r.isTarget);
  if (competitors.length === 0) {
    return {
      hasCompetitors: false,
      hasSizing: false,
      beatable: 0,
      stronger: 0,
      unknown: 0,
      avgWordCount: 0,
      avgLoadTimeMs: 0,
      avgDomainRating: null,
      targetRow,
    };
  }

  let beatable = 0;
  let stronger = 0;
  let unknown = 0;
  let drSum = 0;
  let drCount = 0;
  let wordSum = 0;
  let loadSum = 0;

  for (const c of competitors) {
    wordSum += c.wordCount;
    loadSum += c.loadTimeMs;
    if (c.strengthTier === "smaller" || c.strengthTier === "similar") {
      beatable += 1;
    } else if (c.strengthTier === "bigger" || c.strengthTier === "much-bigger") {
      stronger += 1;
    } else {
      unknown += 1;
    }
    if (typeof c.domainRating === "number") {
      drSum += c.domainRating;
      drCount += 1;
    }
  }

  return {
    hasCompetitors: true,
    hasSizing: beatable + stronger > 0,
    beatable,
    stronger,
    unknown,
    avgWordCount: Math.round(wordSum / competitors.length),
    avgLoadTimeMs: Math.round(loadSum / competitors.length),
    avgDomainRating: drCount > 0 ? Math.round(drSum / drCount) : null,
    targetRow,
  };
}

export function computeAuditFlowStages(report: PageAnalyzerResult): AuditFlowStage[] {
  const { crawl, coreWebVitals, keywordUsage, findings, comparisonRows, aiSuggestions } = report;
  const checks = computeChecksBreakdown(report);
  const mix = computeSerpCompetitorMix(comparisonRows);
  const highCount = findings.filter((f) => f.impact === "High").length;

  // Stage 1: Crawl & Index
  const canonicalOk = isSelfCanonical(crawl.url, crawl.canonicalUrl);
  const crawlBroken = crawl.statusCode === 0 || crawl.statusCode >= 400 || crawl.noindex;
  const crawlStage: AuditFlowStage = {
    id: "crawl",
    step: 1,
    title: "Crawl & Index",
    status: crawlBroken ? "error" : !canonicalOk || crawl.redirectedTo ? "warning" : "pass",
    metric: crawl.statusCode > 0 ? `HTTP ${crawl.statusCode}` : "Unreachable",
    detail: crawl.noindex
      ? "Blocked by noindex"
      : !canonicalOk
        ? "Canonical points elsewhere"
        : crawl.redirectedTo
          ? "Redirects before render"
          : "Indexable & clean",
    targetTab: "onpage",
  };

  // Stage 2: On-Page & Keywords
  const kwCount = keywordUsage
    ? [keywordUsage.inTitle, keywordUsage.inMetaDescription, keywordUsage.inH1, keywordUsage.inUrl].filter(Boolean)
        .length
    : null;
  const wordGap = mix.hasCompetitors && mix.avgWordCount > 0 ? crawl.wordCount / mix.avgWordCount : null;
  const onpageErrors = !crawl.title || crawl.h1Count === 0;
  const onpageWarn = !crawl.metaDescription || crawl.h1Count > 1 || (kwCount !== null && kwCount < 3) || (wordGap !== null && wordGap < 0.7);
  const onpageStage: AuditFlowStage = {
    id: "onpage",
    step: 2,
    title: "On-Page & Keywords",
    status: onpageErrors ? "error" : onpageWarn ? "warning" : "pass",
    metric: kwCount !== null ? `${kwCount}/4 KW hits` : `${checks.passed}/${checks.total} checks`,
    detail: mix.hasCompetitors
      ? `${crawl.wordCount.toLocaleString()} vs ${mix.avgWordCount.toLocaleString()} avg words`
      : `${crawl.wordCount.toLocaleString()} words on page`,
    targetTab: "onpage",
  };

  // Stage 3: Speed & UX
  const altPct =
    crawl.imageCount > 0
      ? Math.round(((crawl.imageCount - crawl.imagesMissingAlt) / crawl.imageCount) * 100)
      : 100;
  const cwvPoor = !!coreWebVitals && (coreWebVitals.lcp > 4 || coreWebVitals.cls > 0.25 || coreWebVitals.inp > 500);
  const cwvWarn = !!coreWebVitals && (coreWebVitals.lcp > 2.5 || coreWebVitals.cls > 0.1 || coreWebVitals.inp > 200);
  const speedStage: AuditFlowStage = {
    id: "speed",
    step: 3,
    title: "Speed & UX",
    status: cwvPoor || crawl.loadTimeMs > 4000 ? "error" : cwvWarn || crawl.loadTimeMs > 2500 || altPct < 100 ? "warning" : "pass",
    metric: `${crawl.loadTimeMs.toLocaleString()}ms`,
    detail: coreWebVitals ? `LCP ${coreWebVitals.lcp}s · ${altPct}% alt text` : `${altPct}% image alt coverage`,
    targetTab: "onpage",
  };

  // Stage 4: SERP Position
  const rank = mix.targetRow?.position ?? null;
  const serpStage: AuditFlowStage = {
    id: "serp",
    step: 4,
    title: "SERP Position",
    status: rank !== null && rank <= 3 ? "pass" : rank !== null ? "warning" : "warning",
    metric: rank !== null ? `Rank #${rank}` : "Outside Top 10",
    detail: mix.hasSizing
      ? `${mix.beatable} beatable of ${mix.beatable + mix.stronger + mix.unknown}`
      : mix.hasCompetitors
        ? `${rowsCountExcludingTarget(comparisonRows)} competitors compared`
        : "No SERP data",
    targetTab: "competitors",
  };

  // Stage 5: Fix-It & AI Plan
  const aiCount = aiSuggestions
    ? aiSuggestions.rankingRecommendations.length + aiSuggestions.aiVisibilityRecommendations.length
    : 0;
  const planStage: AuditFlowStage = {
    id: "plan",
    step: 5,
    title: "Fix-It & AI Plan",
    status: highCount > 0 ? "error" : findings.length > 0 ? "warning" : "pass",
    metric: `${findings.length} ${findings.length === 1 ? "issue" : "issues"}`,
    detail: aiCount > 0
      ? `${highCount} high · ${aiCount} AI actions`
      : highCount > 0
        ? `${highCount} high priority`
        : findings.length === 0
          ? "Ready to compete"
          : "Minor optimizations",
    targetTab: aiCount > 0 ? "ai" : "overview",
  };

  return [crawlStage, onpageStage, speedStage, serpStage, planStage];
}

function rowsCountExcludingTarget(rows: CompetitorComparisonRow[]): number {
  return rows.filter((r) => !r.isTarget).length;
}
