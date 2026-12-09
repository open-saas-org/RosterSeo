"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Link2, Loader2, Unplug } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { GoogleConnectionStatus } from "@/lib/google-connection-status";

export interface GoogleSuiteServiceStatus {
  service: "gsc" | "ga4" | "gbp" | "merchant";
  label: string;
  status: GoogleConnectionStatus;
}

/** Unified Google Account connection banner that links all four Google SEO/analytics services in one OAuth step. */
export function GoogleAccountBanner({
  projectId,
  configured,
  services,
}: {
  projectId: string;
  configured: boolean;
  services: GoogleSuiteServiceStatus[];
}) {
  const router = useRouter();
  const [isDisconnecting, startDisconnect] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const connectedCount = services.filter((s) => s.status === "connected").length;
  const needsReconnectCount = services.filter((s) => s.status === "needs_reconnect").length;
  const allConnected = connectedCount === services.length;
  const anyConnectedOrStale = connectedCount > 0 || needsReconnectCount > 0;

  const connectAllHref = `/api/integrations/google/connect?projectId=${encodeURIComponent(projectId)}&service=all`;

  function handleDisconnectAll() {
    setError(null);
    startDisconnect(async () => {
      try {
        const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/integrations?service=all`, {
          method: "DELETE",
        });
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          throw new Error(body?.error ?? `Disconnect failed (${res.status})`);
        }
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Disconnect failed");
      }
    });
  }

  const badgeLabel = allConnected
    ? "Connected (4/4)"
    : needsReconnectCount > 0
      ? "Needs reconnect"
      : connectedCount > 0
        ? `Partial (${connectedCount}/${services.length})`
        : "Not connected";

  const badgeVariant = allConnected
    ? "default"
    : needsReconnectCount > 0
      ? "destructive"
      : "outline";

  const primaryLabel =
    needsReconnectCount > 0
      ? "Reconnect Google Account"
      : connectedCount > 0
        ? "Connect remaining Google services"
        : "Connect Google Account";

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">Google Account (One-Click Connect)</CardTitle>
            <Badge variant={badgeVariant}>{badgeLabel}</Badge>
          </div>
          <CardDescription>
            {allConnected
              ? "Your Google account is connected for Search Console, Analytics 4, Business Profile, and Merchant Center. Pick each project's property below."
              : "Connect your Google account once to enable Search Console, Analytics 4, Business Profile, and Merchant Center together — then pick a property for each project."}
          </CardDescription>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {!allConnected ? (
            configured ? (
              <a href={connectAllHref} className={cn(buttonVariants({ size: "sm" }))}>
                <Link2 className="size-3.5" />
                {primaryLabel}
              </a>
            ) : (
              <span
                aria-disabled="true"
                className={cn(buttonVariants({ size: "sm" }), "pointer-events-none opacity-50")}
              >
                <Link2 className="size-3.5" />
                {primaryLabel}
              </span>
            )
          ) : null}

          {anyConnectedOrStale ? (
            <Button variant="outline" size="sm" onClick={handleDisconnectAll} disabled={isDisconnecting}>
              {isDisconnecting ? <Loader2 className="size-3.5 animate-spin" /> : <Unplug className="size-3.5" />}
              {allConnected ? "Disconnect Google" : "Disconnect all"}
            </Button>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          {services.map((item) => (
            <div
              key={item.service}
              className="inline-flex items-center gap-1.5 rounded-md border bg-muted/40 px-2.5 py-1 text-xs font-medium"
            >
              {item.status === "connected" ? (
                <CheckCircle2 className="size-3.5 text-success" />
              ) : item.status === "needs_reconnect" ? (
                <AlertTriangle className="size-3.5 text-destructive" />
              ) : (
                <span className="size-2 rounded-full bg-muted-foreground/40" />
              )}
              <span>{item.label}</span>
            </div>
          ))}
        </div>
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </CardContent>
    </Card>
  );
}
