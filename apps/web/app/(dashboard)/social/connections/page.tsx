import { desc, eq } from "drizzle-orm";
import { socialConnections, withUserContext } from "@rosterseo/db";
import { SOCIAL_PLATFORMS } from "@rosterseo/social";
import { PageHeader } from "@/components/page-header";
import { OAuthStatusBanner } from "@/components/oauth-status-banner";
import { SocialConnectionsWorkspace } from "@/components/social/social-connections-workspace";
import type { SocialPlatformDefView } from "@/components/social/types";
import { getCurrentProject } from "@/lib/current-project";

const PLATFORM_NAMES = Object.fromEntries(SOCIAL_PLATFORMS.map((p) => [p.id, p.name]));

function isSocialOAuthConfigured(id: string): boolean {
  switch (id) {
    case "mastodon":
      return true; // Dynamic per-instance registration
    case "linkedin":
      return Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET);
    case "pinterest":
      return Boolean(process.env.PINTEREST_CLIENT_ID && process.env.PINTEREST_CLIENT_SECRET);
    case "facebook_page":
    case "instagram":
      return Boolean(process.env.META_CLIENT_ID && process.env.META_CLIENT_SECRET);
    case "threads":
      return Boolean(process.env.THREADS_CLIENT_ID && process.env.THREADS_CLIENT_SECRET);
    case "x":
      return Boolean(process.env.X_CLIENT_ID && process.env.X_CLIENT_SECRET);
    default:
      return false;
  }
}

export default async function SocialConnectionsPage() {
  const { session, project } = await getCurrentProject();

  const rows = await withUserContext(session.user.id, (tx) =>
    tx.select().from(socialConnections).where(eq(socialConnections.projectId, project.id)).orderBy(desc(socialConnections.connectedAt)),
  );

  const enriched: SocialPlatformDefView[] = SOCIAL_PLATFORMS.map((p) => {
    const oauthReady = p.oauthCapable && isSocialOAuthConfigured(p.id);
    const comingSoon = p.authType === "oauth" && !oauthReady;
    return {
      ...p,
      comingSoon,
      oneClick: oauthReady,
    };
  }).sort((a, b) => {
    const rank = (p: SocialPlatformDefView) => (p.comingSoon ? 2 : p.oneClick ? 0 : 1);
    return rank(a) - rank(b);
  });

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Social Connections" description="Connect the social platforms you want to post to - each is verified live before it's saved." />
      <OAuthStatusBanner platformNames={PLATFORM_NAMES} />
      <SocialConnectionsWorkspace
        projectId={project.id}
        platforms={enriched}
        initialConnections={rows.map((r) => ({
          id: r.id,
          projectId: r.projectId,
          platform: r.platform,
          label: r.label,
          authType: r.authType,
          accountIdentifier: r.accountIdentifier,
          status: r.status as "connected" | "needs_reconnect" | "error",
          lastError: r.lastError,
          connectedAt: r.connectedAt.toISOString(),
        }))}
      />
    </div>
  );
}
