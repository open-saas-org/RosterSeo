import { NextResponse } from "next/server";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { crawlStatusRuns, crawlStatusUrls, withUserContext } from "@rosterseo/db";
import { crawlStatusInspectJob } from "@rosterseo/jobs";
import { requireProjectAccess, withAuth } from "@/lib/api-utils";
import { getProjectGscContext } from "@/lib/crawl-status/gsc-connection";

type RouteParams = { projectId: string };

const DEFAULT_MAX_CHECKS = 200;
const ACTIVE_RUN_STALE_MS = 2 * 60 * 60 * 1000;

export const POST = withAuth<RouteParams>(async (req, ctx, session) => {
  const { projectId } = await ctx.params;
  const project = await requireProjectAccess(projectId, session.user.id);
  if (!project) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let body: { maxChecks?: number; forceRefresh?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    // Optional body.
  }

  const gsc = await getProjectGscContext(session.user.id, project).catch(() => ({
    ok: false as const,
    reason: "needs_reconnect" as const,
  }));
  if (!gsc.ok) {
    return NextResponse.json(
      {
        error: gsc.reason,
        message:
          gsc.reason === "missing_property"
            ? "Select a Google Search Console property first."
            : "Connect Google Search Console on the Integrations page before checking crawl status.",
      },
      { status: 400 },
    );
  }

  const { activeRun, urlCount } = await withUserContext(session.user.id, async (tx) => {
    const [activeRows, countRows] = await Promise.all([
      tx
        .select()
        .from(crawlStatusRuns)
        .where(and(eq(crawlStatusRuns.projectId, projectId), inArray(crawlStatusRuns.status, ["pending", "running"])))
        .orderBy(desc(crawlStatusRuns.startedAt))
        .limit(1),
      tx.select({ value: count() }).from(crawlStatusUrls).where(eq(crawlStatusUrls.projectId, projectId)),
    ]);
    return {
      activeRun: activeRows[0] ?? null,
      urlCount: countRows[0]?.value ?? 0,
    };
  });

  if (activeRun && Date.now() - activeRun.startedAt.getTime() < ACTIVE_RUN_STALE_MS) {
    return NextResponse.json(
      { error: "sweep_already_running", runId: activeRun.id, message: "A crawl status check is already running." },
      { status: 409 },
    );
  }

  if (urlCount === 0) {
    return NextResponse.json(
      { error: "no_sitemap_urls", message: "Sync your sitemap first before running a status check." },
      { status: 400 },
    );
  }

  const maxChecks = Number.isFinite(body.maxChecks)
    ? Math.min(1000, Math.max(1, Math.round(body.maxChecks!)))
    : DEFAULT_MAX_CHECKS;
  const staleAfterDays = body.forceRefresh ? 0 : 7;

  const [run] = await withUserContext(session.user.id, (tx) =>
    tx
      .insert(crawlStatusRuns)
      .values({
        projectId,
        status: "pending",
        sitemapUrl: project.sitemapUrl ?? null,
        urlsTotal: Math.min(maxChecks, urlCount),
        urlsChecked: 0,
        urlsSkipped: Math.max(0, urlCount - maxChecks),
        budgetLimit: maxChecks,
      })
      .returning({ id: crawlStatusRuns.id }),
  );

  await crawlStatusInspectJob.enqueue({
    runId: run!.id,
    projectId,
    userId: session.user.id,
    maxChecks,
    staleAfterDays,
  });

  return NextResponse.json({ runId: run!.id });
});

export const DELETE = withAuth<RouteParams>(async (_req, ctx, session) => {
  const { projectId } = await ctx.params;
  const project = await requireProjectAccess(projectId, session.user.id);
  if (!project) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await withUserContext(session.user.id, (tx) =>
    tx
      .update(crawlStatusRuns)
      .set({ status: "cancelled", completedAt: new Date() })
      .where(and(eq(crawlStatusRuns.projectId, projectId), inArray(crawlStatusRuns.status, ["pending", "running"]))),
  );

  return NextResponse.json({ ok: true });
});
