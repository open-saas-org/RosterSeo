import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { requireProjectAccess } from "@/lib/api-utils";
import { connectBlog } from "@/lib/publish/connect-blog";
import { verifyWordPressAuthToken } from "@/lib/publish/wordpress-auth-token";
import { checkAndIncrementUsage } from "@/lib/usage";

function redirectWithError(req: NextRequest, message: string) {
  return NextResponse.redirect(
    new URL(`/publish/connections?error=${encodeURIComponent(message)}`, req.url),
  );
}

export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  const tokenRaw = req.nextUrl.searchParams.get("token") ?? "";
  const siteUrl = req.nextUrl.searchParams.get("site_url") ?? "";
  const userLogin = req.nextUrl.searchParams.get("user_login") ?? "";
  const appPassword = req.nextUrl.searchParams.get("password") ?? "";

  const token = verifyWordPressAuthToken(tokenRaw);
  if (!token || token.userId !== session.user.id) {
    return redirectWithError(req, "WordPress authorization link expired or invalid. Please try again.");
  }

  const project = await requireProjectAccess(token.projectId, session.user.id);
  if (!project) {
    return redirectWithError(req, "Project not found.");
  }

  if (!siteUrl || !userLogin || !appPassword) {
    return redirectWithError(
      req,
      "WordPress did not return credentials. Make sure Application Passwords are enabled on your site.",
    );
  }

  let parsedReturnedUrl: URL;
  try {
    parsedReturnedUrl = new URL(siteUrl);
  } catch {
    return redirectWithError(req, "WordPress returned an invalid site_url.");
  }

  if (parsedReturnedUrl.origin !== token.siteOrigin) {
    return redirectWithError(req, "Returned WordPress site URL did not match the requested site.");
  }

  const usage = await checkAndIncrementUsage(project.organizationId, "connected_accounts", session.user.id);
  if (!usage.allowed) {
    return redirectWithError(
      req,
      `Connected account limit reached (${usage.used}/${usage.limit}). Upgrade your plan to connect more sites.`,
    );
  }

  try {
    await connectBlog(session.user.id, project.id, {
      platform: "wordpress",
      label: parsedReturnedUrl.hostname,
      siteIdentifier: siteUrl.replace(/\/+$/, ""),
      credentials: {
        username: userLogin,
        appPassword,
      },
    });
  } catch (err) {
    return redirectWithError(
      req,
      err instanceof Error ? err.message : "Could not verify WordPress REST API connection.",
    );
  }

  return NextResponse.redirect(
    new URL(`/publish/connections?connected=${encodeURIComponent("WordPress")}`, req.url),
  );
}
