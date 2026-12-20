"use client";

import Link from "next/link";
import { format, formatDistanceToNow } from "date-fns";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  Loader2,
  Radio,
  RefreshCw,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import {
  formatCrawlerLabel,
  formatEnumLabel,
  getCrawlRecommendation,
  hasCanonicalMismatch,
  isUpdatedSinceCrawl,
} from "@/lib/crawl-status/diagnostics";
import type { CrawlStatusUrlItem, GscPageSignal } from "./crawl-status-types";

function buildGscInspectHref(siteUrl: string, pageUrl: string): string {
  return `https://search.google.com/search-console/inspect?resource_id=${encodeURIComponent(siteUrl)}&id=${encodeURIComponent(pageUrl)}`;
}

function formatDateDetail(iso: string | null): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${format(d, "MMM d, yyyy · HH:mm")} (${formatDistanceToNow(d, { addSuffix: true })})`;
}

function StatusBadge({ status }: { status: CrawlStatusUrlItem["status"] }) {
  if (status === "indexed") return <Badge variant="success">Indexed</Badge>;
  if (status === "error") return <Badge variant="destructive">Error</Badge>;
  if (status === "not_indexed") return <Badge variant="warning">Not Indexed</Badge>;
  return <Badge variant="secondary">Not checked</Badge>;
}

function RecommendationIcon({ severity }: { severity: "healthy" | "warning" | "critical" | "info" }) {
  if (severity === "healthy") return <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />;
  if (severity === "critical") return <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />;
  if (severity === "warning") return <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />;
  return <Info className="mt-0.5 size-4 shrink-0 text-info" />;
}

export function CrawlStatusDetailSheet({
  item,
  open,
  onOpenChange,
  gscPropertyId,
  pageSignal,
  inspecting,
  submittingIndexNow,
  feedback,
  onRecheck,
  onPingIndexNow,
}: {
  item: CrawlStatusUrlItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  gscPropertyId: string | null;
  pageSignal?: GscPageSignal;
  inspecting: boolean;
  submittingIndexNow: boolean;
  feedback?: { type: "success" | "error"; message: string } | null;
  onRecheck: (item: CrawlStatusUrlItem) => void;
  onPingIndexNow: (item: CrawlStatusUrlItem) => void;
}) {
  if (!item) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="right" className="w-full sm:max-w-xl" />
      </Sheet>
    );
  }

  const recommendation = getCrawlRecommendation(item);
  const canonicalMismatch = hasCanonicalMismatch(item.url, item.googleCanonical);
  const updatedSinceCrawl = isUpdatedSinceCrawl(item.sitemapLastmod, item.lastCrawledAt);
  const gscInspectLink =
    item.inspectionResultLink || (gscPropertyId ? buildGscInspectHref(gscPropertyId, item.url) : null);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto p-0 sm:max-w-xl">
        <SheetHeader className="border-b px-6 py-5 pr-12">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={item.status} />
            {item.coverageState ? (
              <Badge variant="outline" className="font-normal">
                {item.coverageState}
              </Badge>
            ) : null}
          </div>
          <SheetTitle className="mt-2 break-all text-base font-semibold leading-snug">
            {item.url}
          </SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-3 text-xs">
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-primary hover:underline"
            >
              Open page <ExternalLink className="size-3" />
            </a>
            {item.lastCheckedAt ? (
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <Clock className="size-3" />
                Checked {formatDistanceToNow(new Date(item.lastCheckedAt), { addSuffix: true })}
              </span>
            ) : (
              <span className="text-muted-foreground">Not inspected yet</span>
            )}
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-5 p-6">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => onRecheck(item)} disabled={inspecting}>
                {inspecting ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                Re-check live
              </Button>
              {gscInspectLink ? (
                <a
                  href={gscInspectLink}
                  target="_blank"
                  rel="noreferrer"
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                >
                  Request indexing in GSC
                  <ExternalLink className="size-3.5" />
                </a>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                onClick={() => onPingIndexNow(item)}
                disabled={submittingIndexNow}
              >
                {submittingIndexNow ? <Loader2 className="animate-spin" /> : <Radio />}
                Ping IndexNow
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Google only allows indexing requests inside Search Console directly. IndexNow notifies Bing, Yandex, Seznam, and Naver (not Google).
              {item.indexNowSubmittedAt
                ? ` Last IndexNow ping: ${formatDistanceToNow(new Date(item.indexNowSubmittedAt), { addSuffix: true })}.`
                : ""}
            </p>
            {feedback ? (
              <p className={cn("text-xs font-medium", feedback.type === "success" ? "text-success" : "text-destructive")}>
                {feedback.message}
              </p>
            ) : null}
          </div>

          <div
            className={cn(
              "rounded-lg border p-4",
              recommendation.severity === "healthy" && "border-success/25 bg-success/5",
              recommendation.severity === "warning" && "border-warning/30 bg-warning/5",
              recommendation.severity === "critical" && "border-destructive/30 bg-destructive/5",
              recommendation.severity === "info" && "border-info/30 bg-info/5",
            )}
          >
            <div className="flex items-start gap-2.5">
              <RecommendationIcon severity={recommendation.severity} />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-semibold">{recommendation.title}</p>
                <p className="text-xs leading-relaxed text-muted-foreground">{recommendation.summary}</p>
                <p className="pt-1 text-xs font-medium text-foreground">Next step: {recommendation.nextStep}</p>
              </div>
            </div>
          </div>

          <Card size="sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Crawling & Indexing</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div>
                <p className="text-muted-foreground">Verdict</p>
                <p className="mt-0.5 font-medium">{formatEnumLabel(item.verdict)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Coverage state</p>
                <p className="mt-0.5 font-medium">{item.coverageState || "—"}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Last crawled by Google</p>
                <p className="mt-0.5 font-medium">{formatDateDetail(item.lastCrawledAt)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Crawled as</p>
                <p className="mt-0.5 font-medium">{formatCrawlerLabel(item.crawledAs)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Page fetch</p>
                <p className="mt-0.5 font-medium">{formatEnumLabel(item.pageFetchState)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Indexing allowed</p>
                <p className="mt-0.5 font-medium">{formatEnumLabel(item.indexingState)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Robots.txt</p>
                <p className="mt-0.5 font-medium">{formatEnumLabel(item.robotsTxtState)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Last checked here</p>
                <p className="mt-0.5 font-medium">{formatDateDetail(item.lastCheckedAt)}</p>
              </div>
            </CardContent>
          </Card>

          <Card size="sm">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between text-sm">
                <span>Canonical & Sitemap Health</span>
                {canonicalMismatch ? <Badge variant="warning">Mismatch</Badge> : null}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-xs">
              <div className="space-y-1">
                <p className="text-muted-foreground">User-declared canonical</p>
                <p className="break-all font-mono text-[11px]">{item.userCanonical || "None declared"}</p>
              </div>
              <div className="space-y-1">
                <p className="text-muted-foreground">Google-selected canonical</p>
                <p
                  className={cn(
                    "break-all font-mono text-[11px]",
                    canonicalMismatch && "font-medium text-warning",
                  )}
                >
                  {item.googleCanonical || "—"}
                </p>
              </div>
              <Separator />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-muted-foreground">Sitemap lastmod</p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">
                      {item.sitemapLastmod ? format(new Date(item.sitemapLastmod), "MMM d, yyyy") : "Not specified"}
                    </span>
                    {updatedSinceCrawl ? <Badge variant="info">Newer than crawl</Badge> : null}
                  </div>
                </div>
                <div>
                  <p className="text-muted-foreground">Source sitemap</p>
                  <p className="mt-0.5 truncate font-mono text-[11px]" title={item.sourceSitemap ?? undefined}>
                    {item.sourceSitemap || "—"}
                  </p>
                </div>
              </div>
              {item.referringUrls.length > 0 ? (
                <>
                  <Separator />
                  <div className="space-y-1.5">
                    <p className="text-muted-foreground">Referring URLs known to Google</p>
                    <ul className="space-y-1">
                      {item.referringUrls.slice(0, 5).map((refUrl) => (
                        <li key={refUrl} className="truncate">
                          <a
                            href={refUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-primary hover:underline"
                          >
                            <span className="truncate">{refUrl}</span>
                            <ExternalLink className="size-3 shrink-0" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                </>
              ) : null}
            </CardContent>
          </Card>

          <Card size="sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Search Signals (28d) & Site Audit</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-xs">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <p className="text-muted-foreground">Clicks</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums">
                    {pageSignal ? pageSignal.clicks.toLocaleString() : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Impressions</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums">
                    {pageSignal ? pageSignal.impressions.toLocaleString() : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">CTR</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums">
                    {pageSignal ? `${(pageSignal.ctr * 100).toFixed(1)}%` : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Avg. Pos</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums">
                    {pageSignal ? pageSignal.position.toFixed(1) : "—"}
                  </p>
                </div>
              </div>

              {item.auditPage ? (
                <>
                  <Separator />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          item.auditPage.statusCode >= 200 && item.auditPage.statusCode < 300
                            ? "success"
                            : item.auditPage.statusCode >= 300 && item.auditPage.statusCode < 400
                              ? "info"
                              : "destructive"
                        }
                      >
                        HTTP {item.auditPage.statusCode}
                      </Badge>
                      <span className="text-muted-foreground">
                        {item.auditPage.wordCount.toLocaleString()} words
                      </span>
                      <span className="text-muted-foreground">
                        · {item.auditPage.issueCount} {item.auditPage.issueCount === 1 ? "issue" : "issues"}
                      </span>
                    </div>
                    <Link
                      href={`/site-audit/${item.auditPage.auditId}/pages/${item.auditPage.pageId}`}
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      View in Site Audit <ExternalLink className="size-3" />
                    </Link>
                  </div>
                  {item.auditPage.title ? (
                    <p className="truncate text-muted-foreground" title={item.auditPage.title}>
                      Title: {item.auditPage.title}
                    </p>
                  ) : null}
                </>
              ) : (
                <p className="text-muted-foreground">No matching page found in your latest Site Audit yet.</p>
              )}
            </CardContent>
          </Card>

          {item.mobileVerdict || item.richResultsVerdict || item.richResultsItems.length > 0 ? (
            <Card size="sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Mobile & Rich Results</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-xs">
                {item.mobileVerdict ? (
                  <div className="flex items-start gap-2">
                    <Smartphone className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                    <div className="space-y-1">
                      <p className="font-medium">Mobile usability: {formatEnumLabel(item.mobileVerdict)}</p>
                      {item.mobileIssues.map((msg) => (
                        <p key={msg} className="text-warning">
                          {msg}
                        </p>
                      ))}
                    </div>
                  </div>
                ) : null}
                {item.richResultsVerdict || item.richResultsItems.length > 0 ? (
                  <div className="flex items-start gap-2">
                    <Sparkles className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                    <div className="space-y-1.5">
                      <p className="font-medium">
                        Rich results: {formatEnumLabel(item.richResultsVerdict)}
                      </p>
                      {item.richResultsItems.map((rr) => (
                        <div key={rr.name} className="space-y-0.5">
                          <p className="text-foreground">{rr.name}</p>
                          {rr.issues.map((iss, idx) => (
                            <p
                              key={`${rr.name}-${idx}`}
                              className={iss.severity === "ERROR" ? "text-destructive" : "text-warning"}
                            >
                              {iss.severity}: {iss.message}
                            </p>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
