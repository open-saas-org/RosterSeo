import { eq } from "drizzle-orm";
import Link from "next/link";
import { FileSearch, Plug } from "lucide-react";
import { isGoogleOAuthConfigured } from "@rosterseo/google";
import { googleConnections, withUserContext } from "@rosterseo/db";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PropertyPicker } from "@/components/integrations/property-picker";
import { cn } from "@/lib/utils";
import { getCurrentProject } from "@/lib/current-project";
import { toConnectionStatus } from "@/lib/google-connection-status";
import { loadCrawlStatusData } from "@/lib/crawl-status/load-crawl-status";
import { CrawlStatusWorkspace } from "@/components/crawl-status/crawl-status-workspace";

export default async function CrawlStatusPage() {
  const { session, project } = await getCurrentProject();
  const configured = isGoogleOAuthConfigured();

  const connections = await withUserContext(session.user.id, (tx) =>
    tx.select().from(googleConnections).where(eq(googleConnections.organizationId, project.organizationId)),
  );
  const conn = connections.find((r) => r.service === "gsc");
  const gsc = toConnectionStatus(conn, project.gscPropertyId, "gsc");
  const connected = configured && gsc.status === "connected";
  const hasProperty = Boolean(gsc.propertyId);

  if (!connected) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader
          title="Crawl Status"
          description={`Sitemap URL index status and crawl diagnostics for ${project.domain}.`}
        />
        {!configured ? (
          <Alert variant="destructive">
            <AlertTitle>Google OAuth is not configured</AlertTitle>
            <AlertDescription>
              <code>GOOGLE_OAUTH_CLIENT_ID</code> and <code>GOOGLE_OAUTH_CLIENT_SECRET</code> are empty, so Search
              Console can&apos;t be connected for any project yet. Set both in <code>.env</code>, then connect from
              Integrations.
            </AlertDescription>
          </Alert>
        ) : null}
        <EmptyState
          icon={FileSearch}
          graphic="site-audit"
          title={
            gsc.status === "needs_reconnect"
              ? "Search Console needs reconnecting"
              : "Connect Search Console to check crawl status"
          }
          description={
            gsc.status === "needs_reconnect"
              ? `Access was revoked for ${project.domain}. Reconnect Search Console on Integrations to inspect your sitemap URLs.`
              : `Link Google Search Console for ${project.domain} to list every URL in your sitemap, see what's indexed, and spot crawl blockers in one place.`
          }
          action={
            <Link href="/integrations" className={cn(buttonVariants({ size: "sm" }))}>
              <Plug className="size-3.5" />
              Go to Integrations
            </Link>
          }
        />
      </div>
    );
  }

  if (!hasProperty) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader
          title="Crawl Status"
          description={`Sitemap URL index status and crawl diagnostics for ${project.domain}.`}
        />
        <Card className="border-lavender/20 bg-lavender/5">
          <CardHeader>
            <CardTitle>Set your Search Console property</CardTitle>
            <CardDescription>
              Connected — choose which verified Search Console property this project should inspect URLs against.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PropertyPicker projectId={project.id} service="gsc" label="Search Console" />
          </CardContent>
        </Card>
      </div>
    );
  }

  const initialData = await loadCrawlStatusData(session.user.id, project, { includeSitemaps: true });

  return (
    <CrawlStatusWorkspace
      projectId={project.id}
      domain={project.domain}
      initialData={initialData}
    />
  );
}
