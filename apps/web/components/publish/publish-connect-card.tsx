"use client";

import { useState } from "react";
import Image from "next/image";
import { AlertTriangle, Check, ExternalLink, Info, Link2, Loader2, Plus, Trash2, Zap } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { IconButton } from "@/components/ui/icon-button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { BlogConnectionView, BlogPlatformDefView } from "./types";

export function PublishConnectCard({
  projectId,
  platform,
  connections,
  onConnectionsChange,
}: {
  projectId: string;
  platform: BlogPlatformDefView;
  connections: BlogConnectionView[];
  onConnectionsChange: (next: BlogConnectionView[]) => void;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showManualForm, setShowManualForm] = useState(!platform.oneClick);
  const [shopifyDomain, setShopifyDomain] = useState("");
  const [wordPressUrl, setWordPressUrl] = useState("");
  const [label, setLabel] = useState("");
  const [siteIdentifier, setSiteIdentifier] = useState("");
  const [credentials, setCredentials] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const isDisabled = Boolean(platform.comingSoon || platform.gated);

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setIsSaving(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/blog/connections`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform: platform.id, label: label || platform.name, siteIdentifier, credentials }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Couldn't connect ${platform.name}.`);
      onConnectionsChange([data.connection, ...connections]);
      setLabel("");
      setSiteIdentifier("");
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
      const res = await fetch(`/api/projects/${projectId}/blog/connections?id=${id}`, { method: "DELETE" });
      if (res.ok) onConnectionsChange(connections.filter((c) => c.id !== id));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <>
      <Card className="flex flex-col justify-between">
        <CardContent className="flex flex-1 flex-col justify-between gap-4 p-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-publish/20 bg-publish/10">
                <Image src={platform.logo} alt="" width={22} height={22} className="rounded" />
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
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-publish/20 bg-publish/10">
                <Image src={platform.logo} alt="" width={20} height={20} className="rounded" />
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
              <span>
                {platform.gated
                  ? platform.gatedNote
                  : platform.oneClick
                    ? `Connect ${platform.name} in one click to authorize publishing.`
                    : platform.helpText || `Enter your ${platform.name} credentials below.`}
                {!platform.gated && platform.helpUrl ? (
                  <a
                    href={platform.helpUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="ml-1 inline-flex items-center gap-0.5 whitespace-nowrap text-primary hover:underline"
                  >
                    Open settings <ExternalLink className="size-3" />
                  </a>
                ) : null}
              </span>
            </p>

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
                        <p className="truncate text-xs text-muted-foreground">{c.siteIdentifier}</p>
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
              <Alert variant="destructive">
                <AlertTriangle />
                <AlertTitle>{error}</AlertTitle>
              </Alert>
            ) : null}

            {!isDisabled && platform.id === "wordpress" ? (
              <form
                className="flex flex-col gap-3 rounded-lg border p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (wordPressUrl.trim()) {
                    window.location.href = `/api/integrations/blog/wordpress/start?projectId=${projectId}&siteUrl=${encodeURIComponent(wordPressUrl.trim())}`;
                  }
                }}
              >
                <p className="text-xs font-medium">One-click connect</p>
                <div className="flex flex-col gap-1.5">
                  <Label className="text-xs text-muted-foreground">WordPress Site URL (https://yoursite.com)</Label>
                  <Input
                    required
                    placeholder="https://yoursite.com"
                    value={wordPressUrl}
                    onChange={(e) => setWordPressUrl(e.target.value)}
                  />
                </div>
                <Button type="submit" size="sm" className="w-full gap-1.5">
                  <Zap className="size-3.5" />
                  Continue to WordPress
                </Button>
              </form>
            ) : null}

            {!isDisabled && platform.oauthCapable ? (
              platform.id === "shopify" ? (
                <form
                  className="flex flex-col gap-3 rounded-lg border p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (shopifyDomain.trim()) {
                      window.location.href = `/api/integrations/blog/connect?projectId=${projectId}&platform=${platform.id}&shopDomain=${encodeURIComponent(shopifyDomain.trim())}`;
                    }
                  }}
                >
                  <p className="text-xs font-medium">One-click connect</p>
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs text-muted-foreground">Shopify Domain (your-store.myshopify.com)</Label>
                    <Input
                      required
                      placeholder="your-store.myshopify.com"
                      value={shopifyDomain}
                      onChange={(e) => setShopifyDomain(e.target.value)}
                    />
                  </div>
                  <Button type="submit" size="sm" className="w-full gap-1.5">
                    <Zap className="size-3.5" />
                    Continue to Shopify
                  </Button>
                </form>
              ) : (
                <a href={`/api/integrations/blog/connect?projectId=${projectId}&platform=${platform.id}`}>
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
                  {platform.id === "wordpress"
                    ? "Or connect manually with an Application Password"
                    : "Or connect manually with a token"}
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
                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs text-muted-foreground">{platform.siteIdentifierLabel}</Label>
                    <Input required value={siteIdentifier} onChange={(e) => setSiteIdentifier(e.target.value)} />
                  </div>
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
