import { NextResponse } from "next/server";
import { fetchGscExactWindow } from "@rosterseo/google";
import { requireProjectAccess, withAuth } from "@/lib/api-utils";
import { normalizeUrlPathKey, type GscPageSignal } from "@/lib/crawl-status/diagnostics";
import { getProjectGscContext } from "@/lib/crawl-status/gsc-connection";

type RouteParams = { projectId: string };

const GSC_LOOKBACK_DAYS = 28;

export const GET = withAuth<RouteParams>(async (_req, ctx, session) => {
  const { projectId } = await ctx.params;
  const project = await requireProjectAccess(projectId, session.user.id);
  if (!project) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const gscByPath: Record<string, GscPageSignal> = {};
  try {
    const gsc = await getProjectGscContext(session.user.id, project);
    if (!gsc.ok) {
      return NextResponse.json({ gscConnected: false, gscByPath });
    }

    const { queryPageRows } = await fetchGscExactWindow(gsc.accessToken, gsc.propertyId, GSC_LOOKBACK_DAYS);
    const byPath = new Map<string, { clicks: number; impressions: number; positionWeighted: number }>();
    for (const row of queryPageRows) {
      if (!row.page) continue;
      const path = normalizeUrlPathKey(row.page);
      const entry = byPath.get(path) ?? { clicks: 0, impressions: 0, positionWeighted: 0 };
      entry.clicks += row.clicks;
      entry.impressions += row.impressions;
      entry.positionWeighted += row.position * row.impressions;
      byPath.set(path, entry);
    }

    for (const [path, entry] of byPath) {
      gscByPath[path] = {
        clicks: entry.clicks,
        impressions: entry.impressions,
        ctr: entry.impressions > 0 ? entry.clicks / entry.impressions : 0,
        position: entry.impressions > 0 ? entry.positionWeighted / entry.impressions : 0,
      };
    }

    return NextResponse.json({ gscConnected: true, gscByPath });
  } catch {
    return NextResponse.json({ gscConnected: false, gscByPath });
  }
});
