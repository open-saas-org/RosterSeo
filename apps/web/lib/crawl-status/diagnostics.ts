export type CrawlStatusState = "unchecked" | "indexed" | "not_indexed" | "error";

export interface CrawlStatusAuditContext {
  auditId: string;
  pageId: string;
  statusCode: number;
  title: string | null;
  wordCount: number;
  metaRobots: string | null;
  canonicalUrl: string | null;
  issueCount: number;
}

export interface CrawlStatusUrlItem {
  id: string;
  projectId: string;
  url: string;
  sourceSitemap: string | null;
  sitemapLastmod: string | null;
  status: CrawlStatusState;
  verdict: string | null;
  coverageState: string | null;
  indexingState: string | null;
  pageFetchState: string | null;
  robotsTxtState: string | null;
  crawledAs: string | null;
  lastCrawledAt: string | null;
  googleCanonical: string | null;
  userCanonical: string | null;
  referringUrls: string[];
  sitemaps: string[];
  inspectionResultLink: string | null;
  mobileVerdict: string | null;
  mobileIssues: string[];
  richResultsVerdict: string | null;
  richResultsItems: Array<{ name: string; issues: Array<{ message: string; severity: string }> }>;
  lastError: string | null;
  lastCheckedAt: string | null;
  indexNowSubmittedAt: string | null;
  auditPage: CrawlStatusAuditContext | null;
}

export interface CrawlStatusRunItem {
  id: string;
  status: "pending" | "running" | "completed" | "quota_paused" | "failed" | "cancelled";
  sitemapUrl: string | null;
  urlsTotal: number;
  urlsChecked: number;
  urlsSkipped: number;
  budgetLimit: number;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface CrawlStatusSummary {
  total: number;
  indexed: number;
  notIndexed: number;
  error: number;
  unchecked: number;
  updatedSinceCrawl: number;
  canonicalMismatch: number;
}

export interface GscSitemapSummary {
  path: string;
  lastSubmitted: string | null;
  lastDownloaded: string | null;
  isPending: boolean;
  isSitemapsIndex: boolean;
  warnings: number;
  errors: number;
  submittedCount: number;
}

export interface GscPageSignal {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export function normalizeUrlPathKey(value: string): string {
  let path = value;
  try {
    path = new URL(value).pathname;
  } catch {
    // Already a bare path.
  }
  path = path.split("?")[0]!.split("#")[0]!;
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return path || "/";
}

function normalizeUrlForCanonicalCompare(value: string): string {
  try {
    const u = new URL(value);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = u.pathname.length > 1 && u.pathname.endsWith("/") ? u.pathname.slice(0, -1) : u.pathname || "/";
    return `${host}${path}${u.search}`;
  } catch {
    return value.trim().toLowerCase().replace(/\/+$/, "");
  }
}

export function isUpdatedSinceCrawl(sitemapLastmod: string | null, lastCrawledAt: string | null): boolean {
  if (!sitemapLastmod || !lastCrawledAt) return false;
  const mod = new Date(sitemapLastmod).getTime();
  const crawled = new Date(lastCrawledAt).getTime();
  if (Number.isNaN(mod) || Number.isNaN(crawled)) return false;
  return mod > crawled + 60 * 1000;
}

export function hasCanonicalMismatch(url: string, googleCanonical: string | null): boolean {
  if (!googleCanonical) return false;
  return normalizeUrlForCanonicalCompare(url) !== normalizeUrlForCanonicalCompare(googleCanonical);
}

export interface CrawlRecommendation {
  severity: "healthy" | "warning" | "critical" | "info";
  title: string;
  summary: string;
  nextStep: string;
  needsIndexingAction: boolean;
}

export function getCrawlRecommendation(
  row: Pick<
    CrawlStatusUrlItem,
    | "url"
    | "status"
    | "verdict"
    | "coverageState"
    | "indexingState"
    | "pageFetchState"
    | "robotsTxtState"
    | "sitemapLastmod"
    | "lastCrawledAt"
    | "googleCanonical"
    | "userCanonical"
    | "lastError"
    | "lastCheckedAt"
  >,
): CrawlRecommendation {
  if (!row.lastCheckedAt || row.status === "unchecked") {
    return {
      severity: "info",
      title: "Waiting for first inspection",
      summary: "This URL is listed in your sitemap but has not been checked against Google Search Console yet.",
      nextStep: "Click Re-check live for an immediate answer or run a status sweep.",
      needsIndexingAction: false,
    };
  }

  if (row.lastError) {
    return {
      severity: "critical",
      title: "Inspection failed",
      summary: row.lastError,
      nextStep: "Verify this URL belongs to your verified Search Console property, then try re-checking.",
      needsIndexingAction: false,
    };
  }

  if (row.robotsTxtState === "DISALLOWED" || row.pageFetchState === "BLOCKED_ROBOTS_TXT") {
    return {
      severity: "critical",
      title: "Blocked by robots.txt",
      summary: "Googlebot is disallowed from crawling this page even though it is listed in your sitemap.",
      nextStep: "Remove the Disallow rule in robots.txt (or remove the URL from your sitemap if it should stay private), then request indexing.",
      needsIndexingAction: true,
    };
  }

  if (row.indexingState && /BLOCKED|NOINDEX/i.test(row.indexingState)) {
    return {
      severity: "critical",
      title: "Blocked by noindex directive",
      summary: "A meta robots tag or X-Robots-Tag HTTP header is telling Google not to index this URL.",
      nextStep: "Remove the noindex directive if this page should rank, or remove it from your sitemap.",
      needsIndexingAction: true,
    };
  }

  if (row.pageFetchState && ["NOT_FOUND", "SOFT_404", "SERVER_ERROR", "REDIRECT_ERROR", "ACCESS_DENIED", "ACCESS_FORBIDDEN"].includes(row.pageFetchState)) {
    const label = formatEnumLabel(row.pageFetchState);
    return {
      severity: "critical",
      title: `Page fetch error (${label})`,
      summary: `Google could not properly retrieve this page (${label}).`,
      nextStep: "Fix the HTTP response or broken redirect so the page returns 200 OK with meaningful content, then request indexing in GSC.",
      needsIndexingAction: true,
    };
  }

  if (hasCanonicalMismatch(row.url, row.googleCanonical)) {
    return {
      severity: "warning",
      title: "Google chose a different canonical URL",
      summary: `Google selected ${row.googleCanonical} instead of this sitemap URL.`,
      nextStep: "Check duplicate content, internal links, and your rel=canonical tag. Remove non-canonical URLs from your sitemap.",
      needsIndexingAction: false,
    };
  }

  const coverage = (row.coverageState ?? "").toLowerCase();
  if (row.status !== "indexed" && coverage.includes("crawled - currently not indexed")) {
    return {
      severity: "warning",
      title: "Crawled, but not indexed",
      summary: "Google visited this page and chose not to index it yet — typically due to thin, duplicate, or low-priority signals.",
      nextStep: "Strengthen content uniqueness, add internal links from indexed pages, and request indexing in Search Console.",
      needsIndexingAction: true,
    };
  }

  if (row.status !== "indexed" && coverage.includes("discovered - currently not indexed")) {
    return {
      severity: "warning",
      title: "Discovered, waiting to be crawled",
      summary: "Google knows this URL exists but has not crawled it yet, often due to crawl priority or weak internal linking.",
      nextStep: "Link to this page from stronger pages on your site and submit a re-indexing request in GSC.",
      needsIndexingAction: true,
    };
  }

  if (row.status !== "indexed") {
    return {
      severity: row.status === "error" ? "critical" : "warning",
      title: row.coverageState || "Not currently indexed",
      summary: "This sitemap URL is not appearing in Google's index right now.",
      nextStep: "Review fetch/canonical details below, fix any blockers, and request indexing directly in Google Search Console.",
      needsIndexingAction: true,
    };
  }

  if (isUpdatedSinceCrawl(row.sitemapLastmod, row.lastCrawledAt)) {
    return {
      severity: "info",
      title: "Updated since last Google crawl",
      summary: "Your sitemap's lastmod date is newer than the last time Googlebot crawled this indexed page.",
      nextStep: "Request re-indexing in GSC if this update is time-sensitive (launch, pricing, or major content refresh).",
      needsIndexingAction: true,
    };
  }

  return {
    severity: "healthy",
    title: "Indexed and healthy",
    summary: row.coverageState || "This URL is indexed by Google with no blocking issues detected.",
    nextStep: "No action needed. Keep internal links and sitemap lastmod accurate.",
    needsIndexingAction: false,
  };
}

export function formatCrawlerLabel(crawledAs: string | null): string {
  if (!crawledAs) return "—";
  if (crawledAs === "MOBILE") return "Googlebot Smartphone";
  if (crawledAs === "DESKTOP") return "Googlebot Desktop";
  return formatEnumLabel(crawledAs);
}

const ENUM_OVERRIDES: Record<string, string> = {
  INDEXING_ALLOWED: "Allowed",
  BLOCKED_BY_META_TAG: "Blocked by noindex meta tag",
  BLOCKED_BY_HTTP_HEADER: "Blocked by X-Robots-Tag header",
  BLOCKED_BY_ROBOTS_TXT: "Blocked by robots.txt",
  DISALLOWED: "Blocked by robots.txt",
  ALLOWED: "Allowed",
  SUCCESSFUL: "Successful",
  SOFT_404: "Soft 404",
  NOT_FOUND: "404 Not found",
  SERVER_ERROR: "5xx Server error",
  REDIRECT_ERROR: "Redirect error",
  PASS: "Pass",
  NEUTRAL: "Neutral",
  FAIL: "Fail",
  PARTIAL: "Partial",
  VERDICT_UNSPECIFIED: "Unspecified",
  ROBOTS_TXT_STATE_UNSPECIFIED: "Unspecified",
  INDEXING_STATE_UNSPECIFIED: "Unspecified",
  PAGE_FETCH_STATE_UNSPECIFIED: "Unspecified",
};

export function formatEnumLabel(value: string | null): string {
  if (!value) return "—";
  if (value in ENUM_OVERRIDES) return ENUM_OVERRIDES[value]!;
  return value
    .toLowerCase()
    .split("_")
    .map((part, idx) => (idx === 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join(" ");
}

export function summarizeCrawlStatusUrls(
  urls: Array<Pick<CrawlStatusUrlItem, "status" | "sitemapLastmod" | "lastCrawledAt" | "url" | "googleCanonical" | "userCanonical">>,
): CrawlStatusSummary {
  let indexed = 0;
  let notIndexed = 0;
  let error = 0;
  let unchecked = 0;
  let updatedSinceCrawl = 0;
  let canonicalMismatch = 0;

  for (const row of urls) {
    if (row.status === "indexed") indexed += 1;
    else if (row.status === "not_indexed") notIndexed += 1;
    else if (row.status === "error") error += 1;
    else unchecked += 1;

    if (isUpdatedSinceCrawl(row.sitemapLastmod, row.lastCrawledAt)) {
      updatedSinceCrawl += 1;
    }
    if (hasCanonicalMismatch(row.url, row.googleCanonical)) {
      canonicalMismatch += 1;
    }
  }

  return {
    total: urls.length,
    indexed,
    notIndexed,
    error,
    unchecked,
    updatedSinceCrawl,
    canonicalMismatch,
  };
}
