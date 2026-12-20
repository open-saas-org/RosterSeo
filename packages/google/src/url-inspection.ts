import { google, type searchconsole_v1 } from "googleapis";

export type CrawlIndexStatus = "indexed" | "not_indexed" | "error";

export interface SearchConsoleSitemap {
  path: string;
  lastSubmitted: string | null;
  lastDownloaded: string | null;
  isPending: boolean;
  isSitemapsIndex: boolean;
  warnings: number;
  errors: number;
  submittedCount: number;
}

export interface RichResultItemSummary {
  name: string;
  issues: Array<{ message: string; severity: string }>;
}

export interface UrlInspectionSummary {
  indexStatus: CrawlIndexStatus;
  verdict: string | null;
  coverageState: string | null;
  indexingState: string | null;
  pageFetchState: string | null;
  robotsTxtState: string | null;
  crawledAs: string | null;
  lastCrawlTime: Date | null;
  googleCanonical: string | null;
  userCanonical: string | null;
  referringUrls: string[];
  sitemaps: string[];
  inspectionResultLink: string | null;
  mobileVerdict: string | null;
  mobileIssues: string[];
  richResultsVerdict: string | null;
  richResultsItems: RichResultItemSummary[];
}

export class GscQuotaExceededError extends Error {
  constructor(message = "Google Search Console URL Inspection daily quota exceeded.") {
    super(message);
    this.name = "GscQuotaExceededError";
  }
}

const HARD_FETCH_ERROR_STATES = new Set([
  "SERVER_ERROR",
  "NOT_FOUND",
  "SOFT_404",
  "BLOCKED_ROBOTS_TXT",
  "REDIRECT_ERROR",
  "ACCESS_DENIED",
  "ACCESS_FORBIDDEN",
  "BLOCKED_DUE_TO_OTHER_4XX",
  "INTERNAL_CRAWL_ERROR",
  "INVALID_URL",
]);

function parseOptionalDate(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Normalizes a Search Console URL Inspection API response into a flat,
 * storage- and UI-friendly summary.
 */
export function normalizeInspectionResult(
  raw: searchconsole_v1.Schema$UrlInspectionResult | undefined,
): UrlInspectionSummary {
  const index = raw?.indexStatusResult;
  const verdict = index?.verdict ?? null;
  const pageFetchState = index?.pageFetchState ?? null;

  let indexStatus: CrawlIndexStatus = "not_indexed";
  if (verdict === "PASS") {
    indexStatus = "indexed";
  } else if (verdict === "FAIL" || (pageFetchState !== null && HARD_FETCH_ERROR_STATES.has(pageFetchState))) {
    indexStatus = "error";
  }

  const mobileIssues = (raw?.mobileUsabilityResult?.issues ?? [])
    .map((issue) => issue.message?.trim() || issue.issueType?.trim() || "")
    .filter((msg) => msg.length > 0);

  const richResultsItems: RichResultItemSummary[] = (raw?.richResultsResult?.detectedItems ?? [])
    .map((item) => ({
      name: item.richResultType?.trim() || "Rich result",
      issues: (item.items ?? []).flatMap((instance) =>
        (instance.issues ?? [])
          .filter((iss) => Boolean(iss.issueMessage?.trim()))
          .map((iss) => ({
            message: iss.issueMessage!.trim(),
            severity: iss.severity ?? "WARNING",
          })),
      ),
    }));

  return {
    indexStatus,
    verdict,
    coverageState: index?.coverageState ?? null,
    indexingState: index?.indexingState ?? null,
    pageFetchState,
    robotsTxtState: index?.robotsTxtState ?? null,
    crawledAs: index?.crawledAs ?? null,
    lastCrawlTime: parseOptionalDate(index?.lastCrawlTime),
    googleCanonical: index?.googleCanonical ?? null,
    userCanonical: index?.userCanonical ?? null,
    referringUrls: (index?.referringUrls ?? []).filter((u): u is string => typeof u === "string" && u.length > 0),
    sitemaps: (index?.sitemap ?? []).filter((u): u is string => typeof u === "string" && u.length > 0),
    inspectionResultLink: raw?.inspectionResultLink ?? null,
    mobileVerdict: raw?.mobileUsabilityResult?.verdict ?? null,
    mobileIssues,
    richResultsVerdict: raw?.richResultsResult?.verdict ?? null,
    richResultsItems,
  };
}

/**
 * Detects Search Console quota/rate-limit errors (HTTP 429, RESOURCE_EXHAUSTED,
 * quotaExceeded, rateLimitExceeded) and rethrows them as GscQuotaExceededError.
 */
export function classifyInspectionError(err: unknown): never {
  const e = err as {
    code?: number | string;
    message?: string;
    response?: {
      status?: number;
      data?: {
        error?: {
          code?: number;
          status?: string;
          message?: string;
          errors?: Array<{ reason?: string; message?: string }>;
        };
      };
    };
  };

  const status = e?.response?.status ?? e?.response?.data?.error?.code ?? e?.code;
  const gStatus = e?.response?.data?.error?.status ?? "";
  const reasons = (e?.response?.data?.error?.errors ?? []).map((item) => item.reason ?? "");
  const message = e?.response?.data?.error?.message ?? e?.message ?? "";

  const isQuota =
    status === 429 ||
    status === "429" ||
    gStatus === "RESOURCE_EXHAUSTED" ||
    reasons.some((r) => r === "quotaExceeded" || r === "rateLimitExceeded" || r === "dailyLimitExceeded") ||
    /quota exceeded|rate limit|too many requests|resource_exhausted/i.test(message);

  if (isQuota) {
    throw new GscQuotaExceededError(message || undefined);
  }

  throw err;
}

/**
 * Lists sitemaps registered in Google Search Console for a verified property.
 * Works with the existing `webmasters.readonly` OAuth scope.
 */
export async function listSearchConsoleSitemaps(
  accessToken: string,
  siteUrl: string,
): Promise<SearchConsoleSitemap[]> {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });

  const searchconsole = google.searchconsole({ version: "v1", auth });
  const res = await searchconsole.sitemaps.list({ siteUrl });

  return (res.data.sitemap ?? [])
    .filter((item) => Boolean(item.path))
    .map((item) => {
      const submittedCount = (item.contents ?? []).reduce((sum, content) => {
        const parsed = Number.parseInt(content.submitted ?? "0", 10);
        return sum + (Number.isFinite(parsed) ? parsed : 0);
      }, 0);
      const warnings = Number.parseInt(item.warnings ?? "0", 10);
      const errors = Number.parseInt(item.errors ?? "0", 10);
      return {
        path: item.path!,
        lastSubmitted: item.lastSubmitted ?? null,
        lastDownloaded: item.lastDownloaded ?? null,
        isPending: Boolean(item.isPending),
        isSitemapsIndex: Boolean(item.isSitemapsIndex),
        warnings: Number.isFinite(warnings) ? warnings : 0,
        errors: Number.isFinite(errors) ? errors : 0,
        submittedCount,
      };
    });
}

/**
 * Calls Google's Search Console URL Inspection API for a single URL.
 * Works with the existing `webmasters.readonly` OAuth scope.
 */
export async function inspectSearchConsoleUrl(
  accessToken: string,
  siteUrl: string,
  inspectionUrl: string,
): Promise<UrlInspectionSummary> {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });

  const searchconsole = google.searchconsole({ version: "v1", auth });
  try {
    const res = await searchconsole.urlInspection.index.inspect({
      requestBody: {
        siteUrl,
        inspectionUrl,
        languageCode: "en-US",
      },
    });
    return normalizeInspectionResult(res.data.inspectionResult);
  } catch (err) {
    classifyInspectionError(err);
  }
}

/**
 * Builds the deep link into Google Search Console's URL Inspection UI,
 * where the user can click "Request indexing" directly.
 */
export function buildGscInspectUrl(siteUrl: string, pageUrl: string): string {
  return `https://search.google.com/search-console/inspect?resource_id=${encodeURIComponent(siteUrl)}&id=${encodeURIComponent(pageUrl)}`;
}
