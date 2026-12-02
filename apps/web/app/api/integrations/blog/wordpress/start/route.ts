import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { requireProjectAccess } from "@/lib/api-utils";
import { signWordPressAuthToken } from "@/lib/publish/wordpress-auth-token";

function normalizeWordPressSiteUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  const projectId = req.nextUrl.searchParams.get("projectId") ?? "";
  const rawSiteUrl = req.nextUrl.searchParams.get("siteUrl") ?? "";

  const project = projectId ? await requireProjectAccess(projectId, session.user.id) : null;
  if (!project) {
    return NextResponse.redirect(
      new URL(`/publish/connections?error=${encodeURIComponent("Project not found.")}`, req.url),
    );
  }

  const parsedSite = normalizeWordPressSiteUrl(rawSiteUrl);
  if (!parsedSite) {
    return NextResponse.redirect(
      new URL(`/publish/connections?error=${encodeURIComponent("Enter a valid WordPress site URL.")}`, req.url),
    );
  }

  const appUrl = (process.env.APP_URL ?? process.env.BETTER_AUTH_URL ?? req.nextUrl.origin).replace(/\/+$/, "");
  const token = signWordPressAuthToken({
    projectId: project.id,
    userId: session.user.id,
    siteOrigin: parsedSite.origin,
  });

  const successUrl = `${appUrl}/api/integrations/blog/wordpress/callback?token=${encodeURIComponent(token)}`;
  const rejectUrl = `${appUrl}/publish/connections?error=${encodeURIComponent("WordPress authorization was cancelled.")}`;

  const basePath = parsedSite.pathname.replace(/\/+$/, "");
  const wpAuthorizeUrl = new URL(`${parsedSite.origin}${basePath}/wp-admin/authorize-application.php`);
  wpAuthorizeUrl.searchParams.set("app_name", "RosterSEO");
  wpAuthorizeUrl.searchParams.set("success_url", successUrl);
  wpAuthorizeUrl.searchParams.set("reject_url", rejectUrl);

  return NextResponse.redirect(wpAuthorizeUrl.toString());
}
