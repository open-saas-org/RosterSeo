"use client";

import { useState } from "react";
import Image from "next/image";
import { AlertTriangle, Check, Info, Link2, Loader2, Plus, Trash2, Zap } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { IconButton } from "@/components/ui/icon-button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { SocialConnectionView, SocialPlatformDefView } from "./types";

export function SocialConnectCard({
  projectId,
  platform,
  connections,
  onConnectionsChange,
}: {
  projectId: string;
  platform: SocialPlatformDefView;
  connections: SocialConnectionView[];
  onConnectionsChange: (next: SocialConnectionView[]) => void;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showManualForm, setShowManualForm] = useState(!platform.oneClick);
  const [label, setLabel] = useState("");
  const [accountIdentifier, setAccountIdentifier] = useState("");
  const [instanceUrl, setInstanceUrl] = useState("");
  const [credentials, setCredentials] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const isDisabled = Boolean(platform.comingSoon);

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setIsSaving(true);
    try {
      const resolvedIdentifier = platform.accountIdentifierSource
        ? (credentials[platform.accountIdentifierSource] ?? "")
        : accountIdentifier;
      const res = await fetch(`/api/projects/${projectId}/social/connections`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: platform.id,
          label: label || platform.name,
          accountIdentifier: resolvedIdentifier,
          credentials,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Couldn't connect ${platform.name}.`);
      onConnectionsChange([data.connection, ...connections]);
      setLabel("");
      setAccountIdentifier("");
      setCredentials({});
    } catch (err) {
      setError(err instanceof Error ? err.message : `Couldn't connect ${platform.name}.`);
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/projects/${projectId}/social/connections?id=${id}`, { method: "DELETE" });
      if (res.ok) onConnectionsChange(connections.filter((c) => c.id !== id));
    } finally {
      setDeletingId(null);
    }
  }

  const oauthHref = platform.requiresInstanceUrl
    ? `/api/integrations/social/connect?projectId=${projectId}&platform=${platform.id}&instanceUrl=${encodeURIComponent(instanceUrl)}`
    : `/api/integrations/social/connect?projectId=${projectId}&platform=${platform.id}`;

  const howToConnect = platform.oauthCapable
    ? platform.requiresInstanceUrl
      ? `Enter your Mastodon instance below (e.g. mastodon.social), then click Connect - you'll log in there and approve access.`
      : `Click Connect - you'll log into ${platform.name} and approve access. We only request permission to post; we never see your password.`
    : `Enter your ${platform.name} credentials below.`;

  return (
    <>
      <Card className="flex flex-col justify-between">
        <CardContent className="flex flex-1 flex-col justify-between gap-4 p-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-sky/20 bg-sky/5">
                <Image src={platform.logo} alt="" width={22} height={22} className="rounded-sm" />
              </div>
              {connections.length > 0 ? (
                <Badge variant="secondary" className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  Connected ({connections.length})
                </Badge>
              ) : isDisabled ? (
                <Badge variant="secondary" className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Coming soon
                </Badge>
              ) : (
                <Badge variant="outline" className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Not linked
                </Badge>
              )}
            </div>

            <div className="space-y-1">
              <p className="font-semibold leading-tight">{platform.name}</p>
              {connections.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="text-left text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                >
                  View Connected Accounts
                </button>
              ) : isDisabled ? (
                <p className="text-xs text-muted-foreground">Coming soon</p>
              ) : (
                <p className="text-xs text-muted-foreground">Connect to start.</p>
              )}
            </div>
          </div>

          <Button
            type="button"
            size="sm"
            variant={isDisabled ? "secondary" : "default"}
            disabled={isDisabled}
            onClick={() => setDrawerOpen(true)}
            className="w-full gap-1.5"
          >
            <Link2 className="size-3.5" />
            {isDisabled ? "Coming soon" : "Connect"}
          </Button>
        </CardContent>
      </Card>

      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader className="border-b pb-4">
            <div className="flex items-center gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-sky/20 bg-sky/5">
                <Image src={platform.logo} alt="" width={20} height={20} className="rounded-sm" />
              </div>
              <div>
                <SheetTitle>{platform.name}</SheetTitle>
                <SheetDescription>Manage connected accounts or link a new one.</SheetDescription>
              </div>
            </div>
          </SheetHeader>

          <div className="flex flex-col gap-5 p-4">
            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              <span>{howToConnect}</span>
            </p>

            {platform.accessNote ? (
              <p className="flex items-start gap-1.5 rounded-md bg-warning/5 px-2.5 py-2 text-xs text-warning">
                <Info className="mt-0.5 size-3.5 shrink-0" />
                <span>{platform.accessNote}</span>
              </p>
            ) : null}

            {connections.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Connected accounts ({connections.length})
                </p>
                <div className="flex flex-col gap-2">
                  {connections.map((c) => (
                    <div key={c.id} className="flex items-center justify-between gap-3 rounded-lg border p-2.5">
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                          <Check className="size-3.5 shrink-0 text-success" />
                          {c.label}
                        </p>
                        {c.accountIdentifier ? (
                          <p className="truncate text-xs text-muted-foreground">{c.accountIdentifier}</p>
                        ) : null}
                        {c.status !== "connected" ? (
                          <p className="mt-0.5 text-xs text-destructive">{c.lastError ?? "Needs reconnecting"}</p>
                        ) : null}
                      </div>
                      <IconButton
                        icon={deletingId === c.id ? Loader2 : Trash2}
                        label={`Disconnect ${c.label}`}
                        disabled={deletingId === c.id}
                        onClick={() => handleDelete(c.id)}
                        className="shrink-0 text-destructive hover:text-destructive"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {error ? (
              <p className="flex items-center gap-1.5 text-xs text-destructive">
                <AlertTriangle className="size-3.5 shrink-0" />
                <span>{error}</span>
              </p>
            ) : null}

            {!isDisabled && platform.oauthCapable ? (
              platform.requiresInstanceUrl ? (
                <div className="flex flex-col gap-2 rounded-lg border p-3">
                  <p className="text-xs font-medium">One-click connect</p>
                  <Label className="text-xs text-muted-foreground">Instance URL</Label>
                  <div className="flex gap-2">
                    <Input
                      placeholder="https://mastodon.social"
                      value={instanceUrl}
                      onChange={(e) => setInstanceUrl(e.target.value)}
                      className="flex-1"
                    />
                    <a
                      href={oauthHref}
                      className={instanceUrl.trim() ? "inline-flex" : "pointer-events-none inline-flex opacity-50"}
                    >
                      <Button type="button" size="sm" className="gap-1.5">
                        <Zap className="size-3.5" />
                        Connect
                      </Button>
                    </a>
                  </div>
                </div>
              ) : (
                <a href={oauthHref}>
                  <Button type="button" size="sm" className="w-full gap-1.5">
                    <Zap className="size-3.5" />
                    Connect {platform.name} - one click
                  </Button>
                </a>
              )
            ) : null}

            {!isDisabled ? (
              !showManualForm ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowManualForm(true)}
                  className="w-fit gap-1.5"
                >
                  <Plus className="size-3.5" />
                  Or connect manually with a token
                </Button>
              ) : (
                <form onSubmit={handleConnect} className="flex flex-col gap-3 rounded-lg border p-3">
                  <p className="text-xs font-medium">
                    {platform.oneClick ? "Manual connection" : `Connect ${platform.name}`}
                  </p>
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs text-muted-foreground">Label</Label>
                    <Input required placeholder={platform.name} value={label} onChange={(e) => setLabel(e.target.value)} />
                  </div>
                  {!platform.accountIdentifierSource ? (
                    <div className="flex flex-col gap-1.5">
                      <Label className="text-xs text-muted-foreground">{platform.accountIdentifierLabel}</Label>
                      <Input required value={accountIdentifier} onChange={(e) => setAccountIdentifier(e.target.value)} />
                    </div>
                  ) : null}
                  {platform.credentialFields.map((field) => (
                    <div key={field.key} className="flex flex-col gap-1.5">
                      <Label className="text-xs text-muted-foreground">{field.label}</Label>
                      <Input
                        required
                        type={field.type === "password" ? "password" : "text"}
                        value={credentials[field.key] ?? ""}
                        onChange={(e) => setCredentials((prev) => ({ ...prev, [field.key]: e.target.value }))}
                      />
                    </div>
                  ))}
                  <Button type="submit" size="sm" disabled={isSaving} className="w-full gap-1.5">
                    {isSaving ? <Loader2 className="size-3.5 animate-spin" /> : null}
                    Connect
                  </Button>
                </form>
              )
            ) : null}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
