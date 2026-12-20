import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { crawlStatusUrls, projects, withUserContext } from "@rosterseo/db";
import { generateIndexNowKey, submitUrlsToIndexNow } from "@rosterseo/indexnow";
import { requireProjectAccess, withAuth } from "@/lib/api-utils";

type RouteParams = { projectId: string };

export const POST = withAuth<RouteParams>(async (req: NextRequest, ctx, session) => {
  const { projectId } = await ctx.params;
  const project = await requireProjectAccess(projectId, session.user.id);
  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  const rawUrls: unknown[] = Array.isArray(body?.urls) ? body.urls : [];
  const urls: string[] = [
    ...new Set(rawUrls.filter((u): u is string => typeof u === "string" && u.trim().length > 0)),
  ];
  if (urls.length === 0) {
    return NextResponse.json({ error: "urls is required and must be a non-empty array" }, { status: 400 });
  }

  let host: string;
  try {
    host = new URL(urls[0]!).host;
  } catch {
    return NextResponse.json({ error: "urls must be absolute URLs" }, { status: 400 });
  }
  const mismatched = urls.some((u) => {
    try {
      return new URL(u).host !== host;
    } catch {
      return true;
    }
  });
  if (mismatched) {
    return NextResponse.json(
      { error: "All urls must share the same host for one IndexNow submission" },
      { status: 400 },
    );
  }

  let key = project.indexnowKey;
  if (!key) {
    key = generateIndexNowKey();
    await withUserContext(session.user.id, (tx) =>
      tx.update(projects).set({ indexnowKey: key }).where(eq(projects.id, projectId)),
    );
  }

  const keyLocation = new URL(`/api/indexnow/${key}`, req.nextUrl.origin).toString();

  try {
    await submitUrlsToIndexNow(host, key, keyLocation, urls);
    const submittedAt = new Date();
    await withUserContext(session.user.id, (tx) =>
      tx
        .update(crawlStatusUrls)
        .set({ indexNowSubmittedAt: submittedAt, updatedAt: submittedAt })
        .where(and(eq(crawlStatusUrls.projectId, projectId), inArray(crawlStatusUrls.url, urls))),
    );
    return NextResponse.json({ submitted: urls.length, submittedAt: submittedAt.toISOString() });
  } catch (err) {
    console.error("Crawl Status IndexNow submission failed", err);
    return NextResponse.json({ error: "indexnow_submit_failed" }, { status: 502 });
  }
});
