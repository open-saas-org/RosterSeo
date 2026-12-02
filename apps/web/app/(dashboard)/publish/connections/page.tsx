import { desc, eq } from "drizzle-orm";
import { blogConnections, withUserContext } from "@rosterseo/db";
import { BLOG_PLATFORMS } from "@rosterseo/publishing";
import { PageHeader } from "@/components/page-header";
import { OAuthStatusBanner } from "@/components/oauth-status-banner";
import { PublishConnectionsWorkspace } from "@/components/publish/publish-connections-workspace";
import type { BlogPlatformDefView } from "@/components/publish/types";
import { getCurrentProject } from "@/lib/current-project";

const PLATFORM_NAMES = Object.fromEntries(BLOG_PLATFORMS.map((p) => [p.id, p.name]));

function isBlogOAuthConfigured(id: string): boolean {
  switch (id) {
    case "wordpress_com":
      return Boolean(process.env.WORDPRESS_COM_CLIENT_ID && process.env.WORDPRESS_COM_CLIENT_SECRET);
    case "tumblr":
      return Boolean(process.env.TUMBLR_CLIENT_ID && process.env.TUMBLR_CLIENT_SECRET);
    case "webflow":
      return Boolean(process.env.WEBFLOW_CLIENT_ID && process.env.WEBFLOW_CLIENT_SECRET);
    case "shopify":
      return Boolean(process.env.SHOPIFY_CLIENT_ID && process.env.SHOPIFY_CLIENT_SECRET);
    case "hubspot":
      return Boolean(process.env.HUBSPOT_CLIENT_ID && process.env.HUBSPOT_CLIENT_SECRET);
    default:
      return false;
  }
}

export default async function PublishConnectionsPage() {
  const { session, project } = await getCurrentProject();

  const rows = await withUserContext(session.user.id, (tx) =>
    tx.select().from(blogConnections).where(eq(blogConnections.projectId, project.id)).orderBy(desc(blogConnections.connectedAt)),
  );

  const enriched: BlogPlatformDefView[] = BLOG_PLATFORMS.map((p) => {
    const isWpOneClick = p.id === "wordpress";
    const oauthReady = p.oauthCapable && isBlogOAuthConfigured(p.id);
    const comingSoon = p.gated || (p.authType === "oauth" && !oauthReady);
    const oneClick = isWpOneClick || oauthReady;
    return {
      ...p,
      comingSoon,
      oneClick,
    };
  }).sort((a, b) => {
    const rank = (p: BlogPlatformDefView) => (p.comingSoon ? 2 : p.oneClick ? 0 : 1);
    return rank(a) - rank(b);
  });

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Publish Connections" description="Connect the blogging platforms you want to publish to - each is verified live before it's saved." />
      <OAuthStatusBanner platformNames={PLATFORM_NAMES} />
      <PublishConnectionsWorkspace
        projectId={project.id}
        platforms={enriched}
        initialConnections={rows.map((r) => ({
          id: r.id,
          projectId: r.projectId,
          platform: r.platform,
          label: r.label,
          authType: r.authType,
          siteIdentifier: r.siteIdentifier,
          status: r.status as "connected" | "needs_reconnect" | "error",
          lastError: r.lastError,
          connectedAt: r.connectedAt.toISOString(),
        }))}
      />
    </div>
  );
}
