import { NextRequest, NextResponse } from "next/server";
import { getGoogleAuthUrl, isGoogleOAuthConfigured, type GoogleConnectTarget } from "@rosterseo/google";
import { auth } from "@/lib/auth";
import { requireProjectAccess } from "@/lib/api-utils";

const VALID_TARGETS = new Set<GoogleConnectTarget>(["all", "gsc", "ga4", "gbp", "merchant", "gmail"]);

// GET /api/integrations/google/connect?projectId=...&service=all|gsc|ga4|gbp|merchant|gmail
//
// Entry point the "Connect Google Account" / "Connect" buttons link to
// directly (a real browser navigation, not a fetch) - it redirects into
// Google's OAuth consent screen, which then redirects back to
// /api/integrations/google/callback. When `service` is omitted or any suite
// service ("all" | "gsc" | "ga4" | "gbp" | "merchant"), all 4 suite scopes
// are requested together so connecting Google once enables every Google
// analytics/SEO service; "gmail" stays isolated for Outreach send-as-you.
export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const projectId = searchParams.get("projectId");
  const rawService = searchParams.get("service") ?? "all";

  if (!projectId || !VALID_TARGETS.has(rawService as GoogleConnectTarget)) {
    return NextResponse.json(
      { error: "projectId and valid service ('all' | 'gsc' | 'ga4' | 'gbp' | 'merchant' | 'gmail') are required" },
      { status: 400 },
    );
  }
  const target = rawService as GoogleConnectTarget;

  const project = await requireProjectAccess(projectId, session.user.id);
  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  if (!isGoogleOAuthConfigured()) {
    const errorPage = target === "gmail" ? "/outreach" : "/integrations";
    return NextResponse.redirect(new URL(`${errorPage}?error=not_configured`, req.url));
  }

  return NextResponse.redirect(getGoogleAuthUrl(projectId, target));
}
