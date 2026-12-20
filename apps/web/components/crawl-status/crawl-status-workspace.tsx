"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, formatDistanceToNow } from "date-fns";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileSearch,
  Globe,
  Loader2,
  PanelRightOpen,
  Play,
  Radio,
  RefreshCw,
  Search,
  Settings2,
  Square,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { FilterSelect } from "@/components/ui/filter-select";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { MetricCard } from "@/components/metric-card";
import { PageHeader } from "@/components/page-header";
import { DataTable, createDataTableColumns, type DataTableColumnDef } from "@/components/data-table";
import { cn } from "@/lib/utils";
import {
  getCrawlRecommendation,
  hasCanonicalMismatch,
  isUpdatedSinceCrawl,
  normalizeUrlPathKey,
} from "@/lib/crawl-status/diagnostics";
import type { CrawlStatusPayload } from "@/lib/crawl-status/load-crawl-status";
import { CrawlStatusDetailSheet } from "./crawl-status-detail-sheet";
import type { CrawlStatusUrlItem, GscPageSignal } from "./crawl-status-types";

type StatusFilter = "all" | "indexed" | "not_indexed" | "error" | "unchecked";

function toDisplayPath(url: string, domain: string): string {
  try {
    const u = new URL(url);
    const cleanDomain = domain.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/.*$/, "").toLowerCase();
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    if (host === cleanDomain) {
      return `${u.pathname}${u.search}` || "/";
    }
    return `${u.hostname}${u.pathname}${u.search}`;
  } catch {
    return url;
  }
}

function buildGscInspectHref(siteUrl: string, pageUrl: string): string {
  return `https://search.google.com/search-console/inspect?resource_id=${encodeURIComponent(siteUrl)}&id=${encodeURIComponent(pageUrl)}`;
}

function toCsvCell(value: unknown): string {
  const str = String(value ?? "");
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = rows.map((row) => row.map(toCsvCell).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function StatusBadge({ status }: { status: CrawlStatusUrlItem["status"] }) {
  if (status === "indexed") return <Badge variant="success">Indexed</Badge>;
  if (status === "error") return <Badge variant="destructive">Error</Badge>;
  if (status === "not_indexed") return <Badge variant="warning">Not Indexed</Badge>;
  return <Badge variant="secondary">Not checked</Badge>;
}

const columnHelper = createDataTableColumns<CrawlStatusUrlItem>();

export function CrawlStatusWorkspace({
  projectId,
  domain,
  initialData,
}: {
  projectId: string;
  domain: string;
  initialData: CrawlStatusPayload;
}) {
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [coverageFilter, setCoverageFilter] = useState("all");
  const [sitemapFilter, setSitemapFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [needsAttentionOnly, setNeedsAttentionOnly] = useState(false);
  const [updatedOnly, setUpdatedOnly] = useState(false);
  const [canonicalOnly, setCanonicalOnly] = useState(false);

  const [sitemapInput, setSitemapInput] = useState(initialData.sitemapUrl ?? `https://${domain}/sitemap.xml`);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isStartingSweep, setIsStartingSweep] = useState(false);
  const [isStoppingSweep, setIsStoppingSweep] = useState(false);
  const [isBulkIndexNow, setIsBulkIndexNow] = useState(false);

  const [inspectingId, setInspectingId] = useState<string | null>(null);
  const [indexNowId, setIndexNowId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "success" | "error" | "info"; message: string } | null>(null);
  const [sheetFeedback, setSheetFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const queryKey = ["crawl-status", projectId];

  const { data } = useQuery<CrawlStatusPayload>({
    queryKey,
    initialData,
    queryFn: async () => {
      const res = await fetch(`/api/projects/${projectId}/crawl-status`);
      if (!res.ok) throw new Error("Failed to load crawl status");
      return res.json();
    },
    refetchInterval: (query) => {
      const status = query.state.data?.latestRun?.status;
      return status === "pending" || status === "running" ? 3000 : false;
    },
  });

  const { data: metricsData } = useQuery<{ gscConnected: boolean; gscByPath: Record<string, GscPageSignal> }>({
    queryKey: ["crawl-status-page-metrics", projectId],
    queryFn: async () => {
      const res = await fetch(`/api/projects/${projectId}/crawl-status/page-metrics`);
      if (!res.ok) throw new Error("Failed to load page metrics");
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
    enabled: data.urls.length > 0,
  });

  const gscByPath = metricsData?.gscByPath ?? {};
  const isRunActive = data.latestRun?.status === "pending" || data.latestRun?.status === "running";
  const summary = data.summary;
  const checkedCount = summary.total - summary.unchecked;
  const indexedPct = checkedCount > 0 ? Math.round((summary.indexed / checkedCount) * 100) : 0;
  const attentionCount = summary.notIndexed + summary.error;

  const selectedItem = useMemo(
    () => (selectedId ? data.urls.find((u) => u.id === selectedId) ?? null : null),
    [data.urls, selectedId],
  );

  const coverageOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of data.urls) {
      const label = row.coverageState || (row.lastError ? "Inspection error" : null);
      if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    return [
      { value: "all", label: "All coverage states" },
      ...sorted.map(([label, count]) => ({ value: label, label: `${label} (${count})` })),
    ];
  }, [data.urls]);

  const sitemapOptions = useMemo(() => {
    const set = new Set<string>();
    for (const row of data.urls) {
      if (row.sourceSitemap) set.add(row.sourceSitemap);
    }
    if (set.size <= 1) return [];
    return [
      { value: "all", label: "All sitemaps" },
      ...[...set].sort().map((s) => ({
        value: s,
        label: s.replace(/^https?:\/\/[^/]+/i, "") || s,
      })),
    ];
  }, [data.urls]);

  const filteredUrls = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.urls.filter((row) => {
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (needsAttentionOnly && row.status !== "not_indexed" && row.status !== "error") return false;
      if (updatedOnly && !isUpdatedSinceCrawl(row.sitemapLastmod, row.lastCrawledAt)) return false;
      if (canonicalOnly && !hasCanonicalMismatch(row.url, row.googleCanonical)) return false;
      if (coverageFilter !== "all") {
        const label = row.coverageState || (row.lastError ? "Inspection error" : "");
        if (label !== coverageFilter) return false;
      }
      if (sitemapFilter !== "all" && row.sourceSitemap !== sitemapFilter) return false;
      if (q) {
        const haystack = `${row.url} ${row.coverageState ?? ""} ${row.lastError ?? ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [data.urls, statusFilter, needsAttentionOnly, updatedOnly, canonicalOnly, coverageFilter, sitemapFilter, search]);

  const nonIndexedUrls = useMemo(
    () => data.urls.filter((u) => u.status === "not_indexed" || u.status === "error").map((u) => u.url),
    [data.urls],
  );

  async function refreshData() {
    await queryClient.invalidateQueries({ queryKey });
  }

  async function handleSyncSitemap(overrideUrl?: string, startCheck = true) {
    setIsSyncing(true);
    setNotice(null);
    try {
      const targetUrl = overrideUrl !== undefined ? overrideUrl : undefined;
      const res = await fetch(`/api/projects/${projectId}/crawl-status/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(targetUrl !== undefined ? { sitemapUrl: targetUrl } : {}),
          startCheck,
          maxChecks: 200,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setNotice({ type: "error", message: json.message || "Could not sync sitemap." });
        return;
      }
      setPopoverOpen(false);
      if (json.sitemapUrl) setSitemapInput(json.sitemapUrl);
      const msg = json.truncated
        ? `Synced ${json.discovered} URLs (capped at 2,000).${json.runId ? " Inspection sweep queued." : ""}`
        : `Synced ${json.discovered} URL${json.discovered === 1 ? "" : "s"} from sitemap.${json.runId ? " Inspection sweep queued." : ""}`;
      setNotice({ type: "success", message: msg });
      await refreshData();
    } catch {
      setNotice({ type: "error", message: "Network error while syncing sitemap." });
    } finally {
      setIsSyncing(false);
    }
  }

  async function handleStartSweep(forceRefresh = false) {
    setIsStartingSweep(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/crawl-status/sweep`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxChecks: 200, forceRefresh }),
      });
      const json = await res.json();
      if (!res.ok) {
        setNotice({ type: "error", message: json.message || "Could not start status check." });
        return;
      }
      setNotice({
        type: "info",
        message: forceRefresh
          ? "Full re-check sweep queued (up to 200 URLs)."
          : "Inspection sweep queued for unchecked and stale URLs.",
      });
      await refreshData();
    } catch {
      setNotice({ type: "error", message: "Network error while starting status check." });
    } finally {
      setIsStartingSweep(false);
    }
  }

  async function handleStopSweep() {
    setIsStoppingSweep(true);
    try {
      await fetch(`/api/projects/${projectId}/crawl-status/sweep`, { method: "DELETE" });
      await refreshData();
    } finally {
      setIsStoppingSweep(false);
    }
  }

  async function handleRecheckSingle(item: CrawlStatusUrlItem) {
    setInspectingId(item.id);
    setSheetFeedback(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/crawl-status/inspect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urlId: item.id }),
      });
      const json = await res.json();
      if (!res.ok) {
        const message = json.message || "Live inspection failed.";
        if (selectedId === item.id) setSheetFeedback({ type: "error", message });
        else setNotice({ type: "error", message });
        return;
      }
      const updated = json.url as CrawlStatusUrlItem;
      queryClient.setQueryData<CrawlStatusPayload>(queryKey, (old) => {
        if (!old) return old;
        const nextUrls = old.urls.map((u) => (u.id === updated.id ? updated : u));
        return {
          ...old,
          urls: nextUrls,
          summary: {
            total: nextUrls.length,
            indexed: nextUrls.filter((u) => u.status === "indexed").length,
            notIndexed: nextUrls.filter((u) => u.status === "not_indexed").length,
            error: nextUrls.filter((u) => u.status === "error").length,
            unchecked: nextUrls.filter((u) => u.status === "unchecked").length,
            updatedSinceCrawl: nextUrls.filter((u) => isUpdatedSinceCrawl(u.sitemapLastmod, u.lastCrawledAt)).length,
            canonicalMismatch: nextUrls.filter((u) => hasCanonicalMismatch(u.url, u.googleCanonical)).length,
          },
        };
      });
      const message = `Updated: ${updated.coverageState || updated.status}.`;
      if (selectedId === item.id) setSheetFeedback({ type: "success", message });
      else setNotice({ type: "success", message: `${toDisplayPath(item.url, domain)} — ${message}` });
    } catch {
      const message = "Network error while inspecting URL.";
      if (selectedId === item.id) setSheetFeedback({ type: "error", message });
      else setNotice({ type: "error", message });
    } finally {
      setInspectingId(null);
    }
  }

  async function handlePingIndexNowSingle(item: CrawlStatusUrlItem) {
    setIndexNowId(item.id);
    setSheetFeedback(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/crawl-status/indexnow`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls: [item.url] }),
      });
      const json = await res.json();
      if (!res.ok) {
        setSheetFeedback({ type: "error", message: json.error || "IndexNow submission failed." });
        return;
      }
      queryClient.setQueryData<CrawlStatusPayload>(queryKey, (old) => {
        if (!old) return old;
        return {
          ...old,
          urls: old.urls.map((u) =>
            u.id === item.id ? { ...u, indexNowSubmittedAt: json.submittedAt } : u,
          ),
        };
      });
      setSheetFeedback({
        type: "success",
        message: "Submitted to IndexNow (Bing, Yandex, Seznam, Naver).",
      });
    } catch {
      setSheetFeedback({ type: "error", message: "Network error submitting to IndexNow." });
    } finally {
      setIndexNowId(null);
    }
  }

  async function handleBulkIndexNow() {
    const batch = nonIndexedUrls.slice(0, 100);
    if (batch.length === 0) return;
    setIsBulkIndexNow(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/crawl-status/indexnow`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls: batch }),
      });
      const json = await res.json();
      if (!res.ok) {
        setNotice({ type: "error", message: "IndexNow rejected the submission." });
        return;
      }
      setNotice({
        type: "success",
        message: `Pinged ${json.submitted} non-indexed URL${json.submitted === 1 ? "" : "s"} via IndexNow (Bing, Yandex, Seznam, Naver — not Google).`,
      });
      await refreshData();
    } catch {
      setNotice({ type: "error", message: "Network error submitting to IndexNow." });
    } finally {
      setIsBulkIndexNow(false);
    }
  }

  function handleExportCsv() {
    const header = [
      "URL",
      "Status",
      "Coverage State",
      "Last Crawled",
      "Sitemap Lastmod",
      "Updated Since Crawl",
      "Canonical Mismatch",
      "Google Canonical",
      "Page Fetch",
      "Indexing State",
      "Robots.txt",
      "Clicks (28d)",
      "Impressions (28d)",
      "Recommended Action",
      "Last Checked",
    ];
    const rows = filteredUrls.map((row) => {
      const signal = gscByPath[normalizeUrlPathKey(row.url)];
      const rec = getCrawlRecommendation(row);
      return [
        row.url,
        row.status,
        row.coverageState ?? row.lastError ?? "",
        row.lastCrawledAt ?? "",
        row.sitemapLastmod ?? "",
        isUpdatedSinceCrawl(row.sitemapLastmod, row.lastCrawledAt) ? "yes" : "no",
        hasCanonicalMismatch(row.url, row.googleCanonical) ? "yes" : "no",
        row.googleCanonical ?? "",
        row.pageFetchState ?? "",
        row.indexingState ?? "",
        row.robotsTxtState ?? "",
        signal?.clicks ?? "",
        signal?.impressions ?? "",
        rec.nextStep,
        row.lastCheckedAt ?? "",
      ];
    });
    downloadCsv(`${domain}-crawl-status.csv`, [header, ...rows]);
  }

  const columns = useMemo<DataTableColumnDef<CrawlStatusUrlItem>[]>(
    () => [
      columnHelper.accessor("url", {
        header: "URL",
        sortFn: "text",
        cell: (info) => {
          const row = info.row.original;
          const displayPath = toDisplayPath(row.url, domain);
          const mismatch = hasCanonicalMismatch(row.url, row.googleCanonical);
          const stale = isUpdatedSinceCrawl(row.sitemapLastmod, row.lastCrawledAt);
          return (
            <div className="flex min-w-[220px] max-w-[380px] flex-col gap-0.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setSheetFeedback(null);
                    setSelectedId(row.id);
                  }}
                  className="truncate text-left font-medium text-foreground hover:text-primary hover:underline"
                  title={row.url}
                >
                  {displayPath}
                </button>
                <a
                  href={row.url}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 text-muted-foreground hover:text-foreground"
                  aria-label={`Open ${row.url}`}
                >
                  <ExternalLink className="size-3" />
                </a>
              </div>
              {mismatch || stale || (row.auditPage && row.auditPage.statusCode >= 400) ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {mismatch ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-warning">
                      <AlertTriangle className="size-3" /> Canonical override
                    </span>
                  ) : null}
                  {stale ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-info">
                      <Clock className="size-3" /> Updated since crawl
                    </span>
                  ) : null}
                  {row.auditPage && row.auditPage.statusCode >= 400 ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-destructive">
                      HTTP {row.auditPage.statusCode}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        },
      }),
      columnHelper.accessor("status", {
        header: "Status",
        sortFn: "text",
        cell: (info) => <StatusBadge status={info.getValue()} />,
      }),
      columnHelper.accessor((row) => row.coverageState || row.lastError || "", {
        id: "coverage",
        header: "Coverage / Issue",
        sortFn: "text",
        cell: (info) => {
          const row = info.row.original;
          const text =
            row.coverageState ||
            row.lastError ||
            (row.status === "unchecked" ? "Pending check" : "—");
          return (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span
                    className={cn(
                      "block max-w-[240px] truncate text-xs",
                      row.lastError ? "text-destructive" : "text-muted-foreground",
                    )}
                  >
                    {text}
                  </span>
                }
              />
              <TooltipContent className="max-w-sm">{text}</TooltipContent>
            </Tooltip>
          );
        },
      }),
      columnHelper.accessor((row) => row.lastCrawledAt ?? "", {
        id: "lastCrawledAt",
        header: "Last Crawled",
        sortFn: "text",
        cell: (info) => {
          const iso = info.getValue();
          if (!iso) {
            return <span className="text-xs text-muted-foreground">Never</span>;
          }
          const d = new Date(iso);
          if (Number.isNaN(d.getTime())) {
            return <span className="text-xs text-muted-foreground">—</span>;
          }
          return (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                    {formatDistanceToNow(d, { addSuffix: true })}
                  </span>
                }
              />
              <TooltipContent>{format(d, "MMM d, yyyy · HH:mm")}</TooltipContent>
            </Tooltip>
          );
        },
      }),
      columnHelper.accessor((row) => gscByPath[normalizeUrlPathKey(row.url)]?.clicks ?? -1, {
        id: "traffic",
        header: "28d Traffic",
        sortFn: "alphanumeric",
        cell: (info) => {
          const signal = gscByPath[normalizeUrlPathKey(info.row.original.url)];
          if (!signal) {
            return <span className="text-xs text-muted-foreground">—</span>;
          }
          return (
            <div className="whitespace-nowrap text-xs tabular-nums">
              <span className="font-medium text-foreground">{signal.clicks.toLocaleString()}</span>
              <span className="text-muted-foreground"> / {signal.impressions.toLocaleString()}</span>
            </div>
          );
        },
      }),
      columnHelper.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: (info) => {
          const row = info.row.original;
          const isChecking = inspectingId === row.id;
          const rec = getCrawlRecommendation(row);
          const gscInspectLink =
            row.inspectionResultLink ||
            (data.gscPropertyId ? buildGscInspectHref(data.gscPropertyId, row.url) : null);

          return (
            <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
              <IconButton
                icon={isChecking ? Loader2 : RefreshCw}
                label="Re-check live (1 GSC call)"
                className={isChecking ? "[&_svg]:animate-spin" : undefined}
                onClick={() => handleRecheckSingle(row)}
                disabled={isChecking}
              />
              {rec.needsIndexingAction && gscInspectLink ? (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <a
                        href={gscInspectLink}
                        target="_blank"
                        rel="noreferrer"
                        className={cn(buttonVariants({ variant: "outline", size: "xs" }), "gap-1")}
                      >
                        Index in GSC
                        <ExternalLink className="size-3" />
                      </a>
                    }
                  />
                  <TooltipContent>
                    Opens Google Search Console URL Inspection to request indexing
                  </TooltipContent>
                </Tooltip>
              ) : null}
              <IconButton
                icon={PanelRightOpen}
                label="Inspect URL details"
                onClick={() => {
                  setSheetFeedback(null);
                  setSelectedId(row.id);
                }}
              />
            </div>
          );
        },
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [domain, gscByPath, inspectingId, data.gscPropertyId],
  );

  const runProgress =
    data.latestRun && data.latestRun.urlsTotal > 0
      ? Math.min(100, Math.round((data.latestRun.urlsChecked / data.latestRun.urlsTotal) * 100))
      : 0;

  return (
    <TooltipProvider delay={150}>
      <div className="flex flex-col gap-5 pb-16">
        <PageHeader
          title="Crawl Status"
          description={
            data.sitemapUrl
              ? `Google Search Console index status for every URL in ${data.sitemapUrl}.`
              : `Sitemap URL index status and crawl diagnostics for ${domain}.`
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
                <PopoverTrigger
                  render={
                    <Button variant="outline" size="sm">
                      <Settings2 />
                      Sitemap
                    </Button>
                  }
                />
                <PopoverContent align="end" className="w-80">
                  <PopoverHeader>
                    <PopoverTitle>Sitemap source</PopoverTitle>
                  </PopoverHeader>
                  <form
                    className="mt-2 flex flex-col gap-2.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSyncSitemap(sitemapInput, true);
                    }}
                  >
                    <Input
                      value={sitemapInput}
                      onChange={(e) => setSitemapInput(e.target.value)}
                      placeholder={`https://${domain}/sitemap.xml`}
                      className="text-xs"
                    />
                    {data.gscSitemaps.length > 0 ? (
                      <div className="flex flex-col gap-1">
                        <span className="text-[11px] text-muted-foreground">Detected in Search Console:</span>
                        <div className="flex flex-wrap gap-1">
                          {data.gscSitemaps.slice(0, 4).map((sm) => (
                            <button
                              key={sm.path}
                              type="button"
                              onClick={() => setSitemapInput(sm.path)}
                              className="truncate rounded-md border bg-muted/50 px-2 py-0.5 text-[11px] hover:bg-muted"
                            >
                              {sm.path.replace(/^https?:\/\/[^/]+/i, "") || sm.path}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => handleSyncSitemap("", false)}
                        disabled={isSyncing}
                      >
                        Auto-discover
                      </Button>
                      <Button type="submit" size="sm" disabled={isSyncing}>
                        {isSyncing ? <Loader2 className="animate-spin" /> : null}
                        Save & sync
                      </Button>
                    </div>
                  </form>
                </PopoverContent>
              </Popover>

              {data.urls.length > 0 ? (
                <>
                  <Button variant="outline" size="sm" onClick={() => handleSyncSitemap(undefined, false)} disabled={isSyncing}>
                    {isSyncing ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                    Sync sitemap
                  </Button>
                  {isRunActive ? (
                    <Button variant="destructive" size="sm" onClick={handleStopSweep} disabled={isStoppingSweep}>
                      {isStoppingSweep ? <Loader2 className="animate-spin" /> : <Square className="size-3.5" />}
                      Stop check
                    </Button>
                  ) : (
                    <Button size="sm" onClick={() => handleStartSweep(false)} disabled={isStartingSweep}>
                      {isStartingSweep ? <Loader2 className="animate-spin" /> : <Play className="size-3.5" />}
                      Check status
                    </Button>
                  )}
                  <Button variant="outline" size="sm" onClick={handleExportCsv} disabled={filteredUrls.length === 0}>
                    <Download />
                    Export
                  </Button>
                </>
              ) : null}
            </div>
          }
        />

        {notice ? (
          <Alert variant={notice.type === "error" ? "destructive" : "default"}>
            <AlertDescription className="flex items-center justify-between gap-2">
              <span>{notice.message}</span>
              <button
                type="button"
                className="text-xs underline underline-offset-2 opacity-80 hover:opacity-100"
                onClick={() => setNotice(null)}
              >
                Dismiss
              </button>
            </AlertDescription>
          </Alert>
        ) : null}

        {data.latestRun && (isRunActive || data.latestRun.status === "quota_paused" || data.latestRun.status === "failed") ? (
          <Card
            size="sm"
            className={cn(
              isRunActive && "border-primary/25 bg-primary/5",
              data.latestRun.status === "quota_paused" && "border-warning/30 bg-warning/5",
              data.latestRun.status === "failed" && "border-destructive/30 bg-destructive/5",
            )}
          >
            <CardContent className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium">
                  {isRunActive ? (
                    <>
                      <Loader2 className="size-4 animate-spin text-primary" />
                      <span>
                        Inspecting URLs via Google Search Console ({data.latestRun.urlsChecked} / {data.latestRun.urlsTotal})
                      </span>
                    </>
                  ) : data.latestRun.status === "quota_paused" ? (
                    <>
                      <AlertTriangle className="size-4 text-warning" />
                      <span>Paused — Search Console daily quota reached</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="size-4 text-destructive" />
                      <span>Last inspection sweep failed</span>
                    </>
                  )}
                </div>
                {data.latestRun.urlsSkipped > 0 && isRunActive ? (
                  <span className="text-xs text-muted-foreground">
                    {data.latestRun.urlsSkipped} queued for next run (budget {data.latestRun.budgetLimit}/run)
                  </span>
                ) : null}
              </div>
              {isRunActive ? <Progress value={runProgress} /> : null}
              {data.latestRun.errorMessage ? (
                <p className="text-xs text-muted-foreground">{data.latestRun.errorMessage}</p>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {data.urls.length === 0 ? (
          <EmptyState
            icon={FileSearch}
            graphic="site-audit"
            title="Load your sitemap to track index status"
            description="We'll list every URL from your sitemap, check each one against Google Search Console in the background, and flag anything that isn't indexed or needs attention."
            action={
              <div className="flex w-full max-w-md flex-col gap-3">
                <div className="flex gap-2">
                  <Input
                    value={sitemapInput}
                    onChange={(e) => setSitemapInput(e.target.value)}
                    placeholder={`https://${domain}/sitemap.xml`}
                    className="h-9 text-sm"
                  />
                  <Button
                    size="sm"
                    className="h-9 shrink-0"
                    disabled={isSyncing}
                    onClick={() => handleSyncSitemap(sitemapInput, true)}
                  >
                    {isSyncing ? <Loader2 className="animate-spin" /> : <Globe />}
                    Load & check
                  </Button>
                </div>
                {data.gscSitemaps.length > 0 ? (
                  <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs text-muted-foreground">
                    <span>Found in GSC:</span>
                    {data.gscSitemaps.slice(0, 3).map((sm) => (
                      <button
                        key={sm.path}
                        type="button"
                        onClick={() => setSitemapInput(sm.path)}
                        className="rounded-md border bg-muted/40 px-2 py-0.5 font-mono text-[11px] hover:bg-muted"
                      >
                        {sm.path.replace(/^https?:\/\/[^/]+/i, "") || sm.path}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            }
          />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                label="Sitemap URLs"
                value={summary.total.toLocaleString()}
                deltaLabel={`${checkedCount.toLocaleString()} checked`}
                icon={Globe}
              />
              <MetricCard
                label="Indexed"
                value={summary.indexed.toLocaleString()}
                suffix={checkedCount > 0 ? ` (${indexedPct}%)` : undefined}
                deltaLabel={checkedCount > 0 ? "of checked URLs" : undefined}
                icon={CheckCircle2}
                accent="primary"
              />
              <MetricCard
                label="Needs Attention"
                value={attentionCount.toLocaleString()}
                deltaLabel={`${summary.notIndexed} not indexed · ${summary.error} errors`}
                icon={AlertTriangle}
              />
              <MetricCard
                label="Unchecked / Updated"
                value={summary.unchecked.toLocaleString()}
                deltaLabel={
                  summary.updatedSinceCrawl > 0
                    ? `${summary.updatedSinceCrawl} updated since crawl`
                    : summary.canonicalMismatch > 0
                      ? `${summary.canonicalMismatch} canonical overrides`
                      : "All up to date"
                }
                icon={Clock}
              />
            </div>

            <Card>
              <CardHeader className="gap-4 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: "all", label: "All", count: summary.total },
                        { id: "indexed", label: "Indexed", count: summary.indexed },
                        { id: "not_indexed", label: "Not Indexed", count: summary.notIndexed },
                        { id: "error", label: "Errors", count: summary.error },
                        { id: "unchecked", label: "Unchecked", count: summary.unchecked },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setStatusFilter(tab.id)}
                        className={cn(
                          "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors",
                          statusFilter === tab.id
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                      >
                        {tab.label}
                        <span
                          className={cn(
                            "tabular-nums",
                            statusFilter === tab.id ? "opacity-80" : "text-muted-foreground",
                          )}
                        >
                          {tab.count}
                        </span>
                      </button>
                    ))}
                  </div>

                  {nonIndexedUrls.length > 0 ? (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            variant="outline"
                            size="xs"
                            disabled={isBulkIndexNow}
                            onClick={handleBulkIndexNow}
                          >
                            {isBulkIndexNow ? <Loader2 className="animate-spin" /> : <Radio />}
                            Ping IndexNow ({Math.min(nonIndexedUrls.length, 100)})
                          </Button>
                        }
                      />
                      <TooltipContent>
                        Notifies Bing, Yandex, Seznam, and Naver about non-indexed URLs. Google does not use IndexNow.
                      </TooltipContent>
                    </Tooltip>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[220px] flex-1 max-w-sm">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter by URL or coverage issue..."
                      className="h-9 pl-8 text-sm"
                    />
                  </div>
                  <FilterSelect
                    value={coverageFilter}
                    onValueChange={setCoverageFilter}
                    options={coverageOptions}
                    triggerClassName="min-w-[190px]"
                  />
                  {sitemapOptions.length > 0 ? (
                    <FilterSelect
                      value={sitemapFilter}
                      onValueChange={setSitemapFilter}
                      options={sitemapOptions}
                      triggerClassName="min-w-[160px]"
                    />
                  ) : null}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setNeedsAttentionOnly((v) => !v)}
                      className={cn(
                        "h-9 rounded-[10px] border px-3 text-xs font-medium transition-colors",
                        needsAttentionOnly
                          ? "border-warning/40 bg-warning/10 text-warning"
                          : "border-border bg-background text-muted-foreground hover:bg-muted/40",
                      )}
                    >
                      Needs attention
                    </button>
                    {summary.updatedSinceCrawl > 0 ? (
                      <button
                        type="button"
                        onClick={() => setUpdatedOnly((v) => !v)}
                        className={cn(
                          "h-9 rounded-[10px] border px-3 text-xs font-medium transition-colors",
                          updatedOnly
                            ? "border-info/40 bg-info/10 text-info"
                            : "border-border bg-background text-muted-foreground hover:bg-muted/40",
                        )}
                      >
                        Updated since crawl ({summary.updatedSinceCrawl})
                      </button>
                    ) : null}
                    {summary.canonicalMismatch > 0 ? (
                      <button
                        type="button"
                        onClick={() => setCanonicalOnly((v) => !v)}
                        className={cn(
                          "h-9 rounded-[10px] border px-3 text-xs font-medium transition-colors",
                          canonicalOnly
                            ? "border-warning/40 bg-warning/10 text-warning"
                            : "border-border bg-background text-muted-foreground hover:bg-muted/40",
                        )}
                      >
                        Canonical mismatch ({summary.canonicalMismatch})
                      </button>
                    ) : null}
                  </div>
                </div>
              </CardHeader>

              <CardContent className="p-0">
                <DataTable
                  columns={columns}
                  data={filteredUrls}
                  pageSize={25}
                  bordered={false}
                  emptyIcon={FileSearch}
                  emptyMessage="No URLs match your current filters."
                />
              </CardContent>
            </Card>

            {data.gscSitemaps.length > 0 ? (
              <Card size="sm">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Registered Sitemaps in Search Console</CardTitle>
                  <CardDescription className="text-xs">
                    Google&apos;s own sitemap processing summary for {data.gscPropertyId}.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  {data.gscSitemaps.map((sm) => (
                    <div
                      key={sm.path}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-xs"
                    >
                      <a
                        href={sm.path}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[11px] font-medium hover:text-primary hover:underline"
                      >
                        <span className="truncate">{sm.path}</span>
                        <ExternalLink className="size-3 shrink-0" />
                      </a>
                      <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
                        {sm.submittedCount > 0 ? (
                          <span className="tabular-nums">{sm.submittedCount.toLocaleString()} submitted</span>
                        ) : null}
                        {sm.lastDownloaded ? (
                          <span>
                            Downloaded {formatDistanceToNow(new Date(sm.lastDownloaded), { addSuffix: true })}
                          </span>
                        ) : null}
                        {sm.errors > 0 ? (
                          <Badge variant="destructive">{sm.errors} errors</Badge>
                        ) : sm.warnings > 0 ? (
                          <Badge variant="warning">{sm.warnings} warnings</Badge>
                        ) : sm.isPending ? (
                          <Badge variant="secondary">Pending</Badge>
                        ) : (
                          <Badge variant="success">Healthy</Badge>
                        )}
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ) : null}
          </>
        )}

        <CrawlStatusDetailSheet
          item={selectedItem}
          open={Boolean(selectedItem)}
          onOpenChange={(open) => {
            if (!open) {
              setSelectedId(null);
              setSheetFeedback(null);
            }
          }}
          gscPropertyId={data.gscPropertyId}
          pageSignal={selectedItem ? gscByPath[normalizeUrlPathKey(selectedItem.url)] : undefined}
          inspecting={selectedItem ? inspectingId === selectedItem.id : false}
          submittingIndexNow={selectedItem ? indexNowId === selectedItem.id : false}
          feedback={sheetFeedback}
          onRecheck={handleRecheckSingle}
          onPingIndexNow={handlePingIndexNowSingle}
        />
      </div>
    </TooltipProvider>
  );
}
