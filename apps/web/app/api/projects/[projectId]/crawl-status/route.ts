import { NextResponse } from "next/server";
import { requireProjectAccess, withAuth } from "@/lib/api-utils";
import { loadCrawlStatusData } from "@/lib/crawl-status/load-crawl-status";

type RouteParams = { projectId: string };

export const GET = withAuth<RouteParams>(async (req, ctx, session) => {
  const { projectId } = await ctx.params;
  const project = await requireProjectAccess(projectId, session.user.id);
  if (!project) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const includeSitemaps = req.nextUrl.searchParams.get("includeSitemaps") === "1";
  const data = await loadCrawlStatusData(session.user.id, project, { includeSitemaps });
  return NextResponse.json(data);
});
