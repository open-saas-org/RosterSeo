import { NextResponse } from "next/server";
import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { crawlStatusRuns, crawlStatusUrls, projects, withUserContext } from "@rosterseo/db";
import { discoverSitemapUrls } from "@rosterseo/crawler";
import { listSearchConsoleSitemaps } from "@rosterseo/google";
import { crawlStatusInspectJob } from "@rosterseo/jobs";
import { requireProjectAccess, withAuth } from "@/lib/api-utils";
import { getProjectGscContext } from "@/lib/crawl-status/gsc-connection";

type RouteParams = { projectId: string };

const MAX_SITEMAP_URLS = 2000;
const DEFAULT_MAX_CHECKS = 200;
const ACTIVE_RUN_STALE_MS = 2 * 60 * 60 * 1000;
const UPSERT_CHUNK_SIZE = 250;

function parseLastmod(raw: string | null): Date | null {
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function validateSitemapUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

export const POST = withAuth<RouteParams>(async (req, ctx, session) => {
  const { projectId } = await ctx.params;
  const project = await requireProjectAccess(projectId, session.user.id);
  if (!project) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let body: { sitemapUrl?: string; startCheck?: boolean; maxChecks?: number } = {};
  try {
    body = await req.json();
  } catch {
    // Optional body.
  }

  let customSitemapUrl: string | undefined = project.sitemapUrl ?? undefined;
  if (typeof body.sitemapUrl === "string") {
    const trimmed = body.sitemapUrl.trim();
    if (trimmed === "") {
      customSitemapUrl = undefined;
      await withUserContext(session.user.id, (tx) =>
        tx.update(projects).set({ sitemapUrl: null }).where(eq(projects.id, projectId)),
      );
    } else {
      const validated = validateSitemapUrl(trimmed);
      if (!validated) {
        return NextResponse.json(
          { error: "invalid_sitemap_url", message: "Enter a valid http:// or https:// sitemap URL." },
          { status: 400 },
        );
      }
      customSitemapUrl = validated;
      await withUserContext(session.user.id, (tx) =>
        tx.update(projects).set({ sitemapUrl: validated }).where(eq(projects.id, projectId)),
      );
    }
  }

  let candidateSitemapUrls: string[] = [];
  if (!customSitemapUrl) {
    try {
      const gsc = await getProjectGscContext(session.user.id, project);
      if (gsc.ok) {
        const gscSitemaps = await listSearchConsoleSitemaps(gsc.accessToken, gsc.propertyId);
        candidateSitemapUrls = gscSitemaps.map((s) => s.path);
      }
    } catch {
      // Best-effort — fall back to /sitemap.xml and robots.txt.
    }
  }

  const discovered = await discoverSitemapUrls({
    domain: project.domain,
    customSitemapUrl,
    candidateSitemapUrls,
    maxUrls: MAX_SITEMAP_URLS,
  });

  if (discovered.entries.length === 0) {
    return NextResponse.json(
      {
        error: "sitemap_not_found",
        message: "Could not find any page URLs in your sitemap. Check the URL or enter a custom sitemap path.",
        errors: discovered.errors,
      },
      { status: 422 },
    );
  }

  const now = new Date();
  const discoveredUrls = discovered.entries.map((entry) => entry.url);

  await withUserContext(session.user.id, async (tx) => {
    for (let i = 0; i < discovered.entries.length; i += UPSERT_CHUNK_SIZE) {
      const chunk = discovered.entries.slice(i, i + UPSERT_CHUNK_SIZE);
      for (const entry of chunk) {
        const lastmod = parseLastmod(entry.lastmod);
        await tx
          .insert(crawlStatusUrls)
          .values({
            projectId,
            url: entry.url,
            sourceSitemap: entry.sourceSitemap,
            sitemapLastmod: lastmod,
            status: "unchecked",
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [crawlStatusUrls.projectId, crawlStatusUrls.url],
            set: {
              sourceSitemap: entry.sourceSitemap,
              sitemapLastmod: lastmod,
              updatedAt: now,
            },
          });
      }
    }

    await tx
      .delete(crawlStatusUrls)
      .where(and(eq(crawlStatusUrls.projectId, projectId), notInArray(crawlStatusUrls.url, discoveredUrls)));
  });

  let runId: string | null = null;
  const shouldStartCheck = body.startCheck !== false;
  if (shouldStartCheck) {
    const gsc = await getProjectGscContext(session.user.id, project).catch(() => ({ ok: false as const }));
    if (gsc.ok) {
      const activeRuns = await withUserContext(session.user.id, (tx) =>
        tx
          .select()
          .from(crawlStatusRuns)
          .where(and(eq(crawlStatusRuns.projectId, projectId), inArray(crawlStatusRuns.status, ["pending", "running"])))
          .orderBy(desc(crawlStatusRuns.startedAt))
          .limit(1),
      );
      const hasActiveRun = activeRuns[0] && Date.now() - activeRuns[0].startedAt.getTime() < ACTIVE_RUN_STALE_MS;

      if (!hasActiveRun) {
        const budget = Number.isFinite(body.maxChecks)
          ? Math.min(1000, Math.max(1, Math.round(body.maxChecks!)))
          : DEFAULT_MAX_CHECKS;
        const [run] = await withUserContext(session.user.id, (tx) =>
          tx
            .insert(crawlStatusRuns)
            .values({
              projectId,
              status: "pending",
              sitemapUrl: discovered.sitemapUrl ?? customSitemapUrl ?? null,
              urlsTotal: Math.min(budget, discovered.entries.length),
              urlsChecked: 0,
              urlsSkipped: Math.max(0, discovered.entries.length - budget),
              budgetLimit: budget,
            })
            .returning({ id: crawlStatusRuns.id }),
        );
        runId = run!.id;
        await crawlStatusInspectJob.enqueue({
          runId,
          projectId,
          userId: session.user.id,
          maxChecks: budget,
          staleAfterDays: 7,
        });
      }
    }
  }

  return NextResponse.json({
    sitemapUrl: discovered.sitemapUrl ?? customSitemapUrl ?? null,
    childSitemaps: discovered.childSitemaps,
    discovered: discovered.entries.length,
    truncated: discovered.truncated,
    runId,
    errors: discovered.errors,
  });
});
