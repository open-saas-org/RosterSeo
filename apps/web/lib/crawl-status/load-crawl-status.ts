import { asc, desc, eq } from "drizzle-orm";
import {
  crawlStatusRuns,
  crawlStatusUrls,
  siteAuditIssues,
  siteAuditPages,
  siteAudits,
  withUserContext,
} from "@rosterseo/db";
import { listSearchConsoleSitemaps } from "@rosterseo/google";
import {
  normalizeUrlPathKey,
  summarizeCrawlStatusUrls,
  type CrawlStatusAuditContext,
  type CrawlStatusRunItem,
  type CrawlStatusState,
  type CrawlStatusSummary,
  type CrawlStatusUrlItem,
  type GscSitemapSummary,
} from "./diagnostics";
import { getProjectGscContext } from "./gsc-connection";

export interface CrawlStatusPayload {
  sitemapUrl: string | null;
  gscPropertyId: string | null;
  urls: CrawlStatusUrlItem[];
  latestRun: CrawlStatusRunItem | null;
  gscSitemaps: GscSitemapSummary[];
  summary: CrawlStatusSummary;
}

export function serializeCrawlStatusUrl(
  row: typeof crawlStatusUrls.$inferSelect,
  auditPage: CrawlStatusAuditContext | null = null,
): CrawlStatusUrlItem {
  const status = (
    row.status === "indexed" || row.status === "not_indexed" || row.status === "error"
      ? row.status
      : "unchecked"
  ) as CrawlStatusState;

  return {
    id: row.id,
    projectId: row.projectId,
    url: row.url,
    sourceSitemap: row.sourceSitemap ?? null,
    sitemapLastmod: row.sitemapLastmod ? row.sitemapLastmod.toISOString() : null,
    status,
    verdict: row.verdict ?? null,
    coverageState: row.coverageState ?? null,
    indexingState: row.indexingState ?? null,
    pageFetchState: row.pageFetchState ?? null,
    robotsTxtState: row.robotsTxtState ?? null,
    crawledAs: row.crawledAs ?? null,
    lastCrawledAt: row.lastCrawledAt ? row.lastCrawledAt.toISOString() : null,
    googleCanonical: row.googleCanonical ?? null,
    userCanonical: row.userCanonical ?? null,
    referringUrls: row.referringUrls ?? [],
    sitemaps: row.sitemaps ?? [],
    inspectionResultLink: row.inspectionResultLink ?? null,
    mobileVerdict: row.mobileVerdict ?? null,
    mobileIssues: row.mobileIssues ?? [],
    richResultsVerdict: row.richResultsVerdict ?? null,
    richResultsItems: row.richResultsItems ?? [],
    lastError: row.lastError ?? null,
    lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
    indexNowSubmittedAt: row.indexNowSubmittedAt ? row.indexNowSubmittedAt.toISOString() : null,
    auditPage,
  };
}

export function serializeCrawlStatusRun(row: typeof crawlStatusRuns.$inferSelect): CrawlStatusRunItem {
  return {
    id: row.id,
    status: row.status as CrawlStatusRunItem["status"],
    sitemapUrl: row.sitemapUrl ?? null,
    urlsTotal: row.urlsTotal,
    urlsChecked: row.urlsChecked,
    urlsSkipped: row.urlsSkipped,
    budgetLimit: row.budgetLimit,
    errorMessage: row.errorMessage ?? null,
    startedAt: row.startedAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
  };
}

export async function loadCrawlStatusData(
  userId: string,
  project: { id: string; organizationId: string; domain: string; gscPropertyId: string | null; sitemapUrl: string | null },
  options: { includeSitemaps?: boolean } = {},
): Promise<CrawlStatusPayload> {
  const { rows, latestRunRow, auditByPath } = await withUserContext(userId, async (tx) => {
    const [urlRows, runRows, latestAuditRows] = await Promise.all([
      tx
        .select()
        .from(crawlStatusUrls)
        .where(eq(crawlStatusUrls.projectId, project.id))
        .orderBy(asc(crawlStatusUrls.url)),
      tx
        .select()
        .from(crawlStatusRuns)
        .where(eq(crawlStatusRuns.projectId, project.id))
        .orderBy(desc(crawlStatusRuns.startedAt))
        .limit(1),
      tx
        .select({ id: siteAudits.id })
        .from(siteAudits)
        .where(eq(siteAudits.projectId, project.id))
        .orderBy(desc(siteAudits.startedAt))
        .limit(1),
    ]);

    const auditMap = new Map<string, CrawlStatusAuditContext>();
    const latestAudit = latestAuditRows[0];
    if (latestAudit) {
      const [pages, issues] = await Promise.all([
        tx
          .select({
            id: siteAuditPages.id,
            url: siteAuditPages.url,
            statusCode: siteAuditPages.statusCode,
            title: siteAuditPages.title,
            wordCount: siteAuditPages.wordCount,
            metaRobots: siteAuditPages.metaRobots,
            canonicalUrl: siteAuditPages.canonicalUrl,
          })
          .from(siteAuditPages)
          .where(eq(siteAuditPages.auditId, latestAudit.id)),
        tx
          .select({ url: siteAuditIssues.url })
          .from(siteAuditIssues)
          .where(eq(siteAuditIssues.auditId, latestAudit.id)),
      ]);

      const issueCountByPath = new Map<string, number>();
      for (const issue of issues) {
        const key = normalizeUrlPathKey(issue.url);
        issueCountByPath.set(key, (issueCountByPath.get(key) ?? 0) + 1);
      }

      for (const page of pages) {
        const key = normalizeUrlPathKey(page.url);
        auditMap.set(key, {
          auditId: latestAudit.id,
          pageId: page.id,
          statusCode: page.statusCode,
          title: page.title ?? null,
          wordCount: page.wordCount,
          metaRobots: page.metaRobots ?? null,
          canonicalUrl: page.canonicalUrl ?? null,
          issueCount: issueCountByPath.get(key) ?? 0,
        });
      }
    }

    return {
      rows: urlRows,
      latestRunRow: runRows[0] ?? null,
      auditByPath: auditMap,
    };
  });

  const urls = rows.map((row) => serializeCrawlStatusUrl(row, auditByPath.get(normalizeUrlPathKey(row.url)) ?? null));
  const latestRun = latestRunRow ? serializeCrawlStatusRun(latestRunRow) : null;

  let gscSitemaps: GscSitemapSummary[] = [];
  if (options.includeSitemaps) {
    try {
      const ctx = await getProjectGscContext(userId, project);
      if (ctx.ok) {
        gscSitemaps = await listSearchConsoleSitemaps(ctx.accessToken, ctx.propertyId);
      }
    } catch {
      // Best-effort only — cached crawl status table must never fail because sitemaps.list did.
    }
  }

  return {
    sitemapUrl: project.sitemapUrl ?? latestRun?.sitemapUrl ?? null,
    gscPropertyId: project.gscPropertyId,
    urls,
    latestRun,
    gscSitemaps,
    summary: summarizeCrawlStatusUrls(urls),
  };
}
