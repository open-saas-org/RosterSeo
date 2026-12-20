import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import {
  crawlStatusUrls,
  siteAuditIssues,
  siteAuditPages,
  siteAudits,
  withUserContext,
} from "@rosterseo/db";
import { GoogleReauthRequiredError, GscQuotaExceededError, inspectSearchConsoleUrl } from "@rosterseo/google";
import { requireProjectAccess, withAuth } from "@/lib/api-utils";
import { normalizeUrlPathKey, type CrawlStatusAuditContext } from "@/lib/crawl-status/diagnostics";
import { getProjectGscContext } from "@/lib/crawl-status/gsc-connection";
import { serializeCrawlStatusUrl } from "@/lib/crawl-status/load-crawl-status";

type RouteParams = { projectId: string };

export const POST = withAuth<RouteParams>(async (req, ctx, session) => {
  const { projectId } = await ctx.params;
  const project = await requireProjectAccess(projectId, session.user.id);
  if (!project) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  const urlId = typeof body?.urlId === "string" ? body.urlId.trim() : "";
  if (!urlId) {
    return NextResponse.json({ error: "urlId is required" }, { status: 400 });
  }

  const [row] = await withUserContext(session.user.id, (tx) =>
    tx
      .select()
      .from(crawlStatusUrls)
      .where(and(eq(crawlStatusUrls.id, urlId), eq(crawlStatusUrls.projectId, projectId)))
      .limit(1),
  );
  if (!row) {
    return NextResponse.json({ error: "URL not found" }, { status: 404 });
  }

  let gsc;
  try {
    gsc = await getProjectGscContext(session.user.id, project);
  } catch (err) {
    if (err instanceof GoogleReauthRequiredError) {
      return NextResponse.json(
        { error: "gsc_reauth_required", message: "Google Search Console access was revoked. Reconnect on Integrations." },
        { status: 401 },
      );
    }
    throw err;
  }

  if (!gsc.ok) {
    return NextResponse.json(
      { error: gsc.reason, message: "Connect Google Search Console and pick a property first." },
      { status: 400 },
    );
  }

  try {
    const summary = await inspectSearchConsoleUrl(gsc.accessToken, gsc.propertyId, row.url);
    const now = new Date();
    const [updated] = await withUserContext(session.user.id, (tx) =>
      tx
        .update(crawlStatusUrls)
        .set({
          status: summary.indexStatus,
          verdict: summary.verdict,
          coverageState: summary.coverageState,
          indexingState: summary.indexingState,
          pageFetchState: summary.pageFetchState,
          robotsTxtState: summary.robotsTxtState,
          crawledAs: summary.crawledAs,
          lastCrawledAt: summary.lastCrawlTime,
          googleCanonical: summary.googleCanonical,
          userCanonical: summary.userCanonical,
          referringUrls: summary.referringUrls,
          sitemaps: summary.sitemaps,
          inspectionResultLink: summary.inspectionResultLink,
          mobileVerdict: summary.mobileVerdict,
          mobileIssues: summary.mobileIssues,
          richResultsVerdict: summary.richResultsVerdict,
          richResultsItems: summary.richResultsItems,
          lastError: null,
          lastCheckedAt: now,
          updatedAt: now,
        })
        .where(eq(crawlStatusUrls.id, row.id))
        .returning(),
    );

    const auditPage = await withUserContext(session.user.id, async (tx): Promise<CrawlStatusAuditContext | null> => {
      const [latestAudit] = await tx
        .select({ id: siteAudits.id })
        .from(siteAudits)
        .where(eq(siteAudits.projectId, projectId))
        .orderBy(desc(siteAudits.startedAt))
        .limit(1);
      if (!latestAudit) return null;

      const targetKey = normalizeUrlPathKey(row.url);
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
      const match = pages.find((p) => normalizeUrlPathKey(p.url) === targetKey);
      if (!match) return null;
      const issueCount = issues.filter((i) => normalizeUrlPathKey(i.url) === targetKey).length;
      return {
        auditId: latestAudit.id,
        pageId: match.id,
        statusCode: match.statusCode,
        title: match.title ?? null,
        wordCount: match.wordCount,
        metaRobots: match.metaRobots ?? null,
        canonicalUrl: match.canonicalUrl ?? null,
        issueCount,
      };
    });

    return NextResponse.json({ url: serializeCrawlStatusUrl(updated!, auditPage) });
  } catch (err) {
    if (err instanceof GscQuotaExceededError) {
      return NextResponse.json(
        {
          error: "gsc_quota_exceeded",
          message: "Google Search Console daily URL Inspection quota reached. Try again after quota resets.",
        },
        { status: 429 },
      );
    }
    if (err instanceof GoogleReauthRequiredError) {
      return NextResponse.json(
        {
          error: "gsc_reauth_required",
          message: "Google Search Console access was revoked. Reconnect on Integrations.",
        },
        { status: 401 },
      );
    }
    const message = err instanceof Error ? err.message : "URL inspection failed.";
    await withUserContext(session.user.id, (tx) =>
      tx
        .update(crawlStatusUrls)
        .set({ lastError: message.slice(0, 500), lastCheckedAt: new Date(), updatedAt: new Date() })
        .where(eq(crawlStatusUrls.id, row.id)),
    );
    return NextResponse.json({ error: "inspection_failed", message }, { status: 502 });
  }
});
