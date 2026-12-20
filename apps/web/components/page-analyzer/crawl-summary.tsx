import {
  AlignLeft,
  Check,
  Clock3,
  Code2,
  Link2,
  ListTree,
  X,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { CrawledPageResult } from "@rosterseo/crawler";
import type { KeywordMetrics } from "@rosterseo/dataforseo";
import type { PageSpeedMetrics } from "@rosterseo/google/pagespeed";
import type { KeywordUsageCheck } from "@/components/page-analyzer/analysis";

function Stat({
  icon: Icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint?: string;
  tone?: "warning" | "destructive";
}) {
  return (
    <div className="flex items-start gap-3 rounded-lg border p-3">
      <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
        <Icon className="size-4 text-muted-foreground" />
      </div>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p
          className={cn(
            "text-sm font-semibold tabular-nums",
            tone === "warning" && "text-warning",
            tone === "destructive" && "text-destructive",
          )}
        >
          {value}
        </p>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
    </div>
  );
}

function CheckChip({ label, ok, warn }: { label: string; ok: boolean; warn?: boolean }) {
  return (
    <Badge variant={ok ? "success" : warn ? "warning" : "destructive"} className="gap-1">
      {ok ? <Check className="size-3" /> : <X className="size-3" />}
      {label}
    </Badge>
  );
}

function CwvGauge({
  label,
  value,
  unit,
  goodMax,
  warnMax,
  scaleMax,
}: {
  label: string;
  value: number;
  unit: string;
  goodMax: number;
  warnMax: number;
  scaleMax: number;
}) {
  const status: "Good" | "Needs work" | "Poor" =
    value <= goodMax ? "Good" : value <= warnMax ? "Needs work" : "Poor";
  const variant = status === "Good" ? "success" : status === "Needs work" ? "warning" : "destructive";
  const goodPct = Math.round((goodMax / scaleMax) * 100);
  const warnPct = Math.round(((warnMax - goodMax) / scaleMax) * 100);
  const poorPct = Math.max(0, 100 - goodPct - warnPct);
  const markerPct = Math.max(2, Math.min(98, (value / scaleMax) * 100));

  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <Badge variant={variant}>{status}</Badge>
      </div>
      <p className="text-lg font-bold tabular-nums">
        {value}
        <span className="ml-0.5 text-xs font-normal text-muted-foreground">{unit}</span>
      </p>
      <div className="relative pt-1">
        <div className="flex h-2 w-full overflow-hidden rounded-full">
          <div className="bg-success/80" style={{ width: `${goodPct}%` }} />
          <div className="bg-warning/80" style={{ width: `${warnPct}%` }} />
          <div className="bg-destructive/80" style={{ width: `${poorPct}%` }} />
        </div>
        <span
          className="absolute top-0 h-4 w-1 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-background"
          style={{ left: `${markerPct}%` }}
          aria-hidden="true"
        />
      </div>
      <div className="flex justify-between text-[10px] tabular-nums text-muted-foreground">
        <span>0{unit}</span>
        <span>≤{goodMax}{unit}</span>
        <span>≤{warnMax}{unit}</span>
      </div>
    </div>
  );
}

function CoverageRing({
  percentage,
  label,
  sublabel,
}: {
  percentage: number;
  label: string;
  sublabel: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(percentage)));
  const r = 24;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (clamped / 100) * circumference;
  const strokeColor = clamped === 100 ? "var(--success)" : clamped >= 60 ? "var(--warning)" : "var(--destructive)";

  return (
    <div className="flex items-center gap-3 rounded-lg border p-3">
      <div className="relative size-14 shrink-0">
        <svg viewBox="0 0 60 60" className="size-14 -rotate-90" aria-hidden="true">
          <circle cx="30" cy="30" r={r} fill="none" stroke="var(--muted)" strokeWidth="6" />
          <circle
            cx="30"
            cy="30"
            r={r}
            fill="none"
            stroke={strokeColor}
            strokeWidth="6"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-xs font-bold tabular-nums">
          {clamped}%
        </span>
      </div>
      <div className="min-w-0">
        <p className="text-xs font-medium text-foreground">{label}</p>
        <p className="text-xs text-muted-foreground">{sublabel}</p>
      </div>
    </div>
  );
}

export function CrawlSummary({
  crawl,
  coreWebVitals,
  keywordMetrics,
  keywordUsage,
  targetKeyword,
}: {
  crawl: CrawledPageResult;
  coreWebVitals: PageSpeedMetrics | null;
  keywordMetrics: KeywordMetrics | null;
  keywordUsage?: KeywordUsageCheck;
  targetKeyword: string;
}) {
  const altCoveragePct =
    crawl.imageCount > 0 ? ((crawl.imageCount - crawl.imagesMissingAlt) / crawl.imageCount) * 100 : 100;
  const totalLinks = crawl.links.length + crawl.externalLinkCount;
  const internalPct = totalLinks > 0 ? Math.round((crawl.links.length / totalLinks) * 100) : 0;
  const externalPct = totalLinks > 0 ? 100 - internalPct : 0;

  const densityPct = keywordUsage?.densityPercent ?? 0;
  const densityMarker = Math.max(2, Math.min(98, (densityPct / 4) * 100));
  const densityInSweetSpot = densityPct >= 0.5 && densityPct <= 2.5;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Page snapshot & technical health</CardTitle>
              <CardDescription className="break-all">{crawl.url}</CardDescription>
            </div>
            {keywordMetrics ? (
              <Badge variant="seo">Vol. {keywordMetrics.searchVolume.toLocaleString()}/mo</Badge>
            ) : (
              <Badge variant="outline">Volume data not found</Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">Technical checks</p>
            <div className="flex flex-wrap items-center gap-2">
              <CheckChip label="Title tag" ok={!!crawl.title} />
              <CheckChip label="Meta description" ok={!!crawl.metaDescription} warn />
              <CheckChip label="Single H1" ok={crawl.h1Count === 1} warn={crawl.h1Count > 1} />
              <CheckChip label="Not noindex" ok={!crawl.noindex} />
              <CheckChip
                label={`HTTP ${crawl.statusCode || "failed"}`}
                ok={crawl.statusCode > 0 && crawl.statusCode < 400}
              />
            </div>
          </div>

          {coreWebVitals ? (
            <div className="flex flex-col gap-2 border-t pt-4">
              <p className="text-xs font-medium text-muted-foreground">Core Web Vitals thresholds</p>
              <div className="grid gap-3 md:grid-cols-3">
                <CwvGauge label="LCP (Largest Contentful Paint)" value={coreWebVitals.lcp} unit="s" goodMax={2.5} warnMax={4} scaleMax={5} />
                <CwvGauge label="CLS (Cumulative Layout Shift)" value={coreWebVitals.cls} unit="" goodMax={0.1} warnMax={0.25} scaleMax={0.4} />
                <CwvGauge label="INP (Interaction to Next Paint)" value={coreWebVitals.inp} unit="ms" goodMax={200} warnMax={500} scaleMax={700} />
              </div>
            </div>
          ) : null}

          {keywordUsage ? (
            <div className="flex flex-col gap-3 border-t pt-4">
              <p className="text-xs font-medium text-muted-foreground">
                Target keyword placement — &ldquo;{targetKeyword}&rdquo;
              </p>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {[
                  { label: "Title tag", ok: keywordUsage.inTitle },
                  { label: "Meta description", ok: keywordUsage.inMetaDescription },
                  { label: "H1 heading", ok: keywordUsage.inH1 },
                  { label: "URL slug", ok: keywordUsage.inUrl },
                ].map((slot) => (
                  <div
                    key={slot.label}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs font-medium",
                      slot.ok ? "border-success/25 bg-success/5 text-success" : "border-destructive/20 bg-destructive/5 text-destructive",
                    )}
                  >
                    <span>{slot.label}</span>
                    {slot.ok ? <Check className="size-3.5 shrink-0" /> : <X className="size-3.5 shrink-0" />}
                  </div>
                ))}
              </div>
              <div className="rounded-lg border bg-muted/20 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-foreground">
                    Keyword density: <span className="tabular-nums">{keywordUsage.densityPercent}%</span>
                  </span>
                  <span className="text-muted-foreground">
                    <span className="font-semibold tabular-nums text-foreground">{keywordUsage.occurrencesInBody}</span>{" "}
                    occurrences in body · ideal range 0.5%–2.5%
                  </span>
                </div>
                <div className="relative mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="absolute top-0 bottom-0 bg-success/35"
                    style={{ left: "12.5%", width: "50%" }}
                    aria-hidden="true"
                  />
                  <span
                    className={cn(
                      "absolute top-0 bottom-0 w-1.5 -translate-x-1/2 rounded-full",
                      densityInSweetSpot ? "bg-success" : "bg-warning",
                    )}
                    style={{ left: `${densityMarker}%` }}
                    aria-hidden="true"
                  />
                </div>
                <div className="mt-1 flex justify-between text-[10px] tabular-nums text-muted-foreground">
                  <span>0%</span>
                  <span>0.5%</span>
                  <span>2.5%</span>
                  <span>4%+</span>
                </div>
              </div>
            </div>
          ) : null}

          <div className="grid gap-3 border-t pt-4 md:grid-cols-3">
            <CoverageRing
              percentage={altCoveragePct}
              label="Image alt text"
              sublabel={
                crawl.imageCount === 0
                  ? "No images on page"
                  : `${crawl.imageCount - crawl.imagesMissingAlt} of ${crawl.imageCount} have alt text`
              }
            />

            <div className="flex flex-col justify-between gap-2 rounded-lg border p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <Link2 className="size-3.5 text-muted-foreground" />
                  Link split
                </span>
                <span className="tabular-nums text-muted-foreground">{totalLinks} total</span>
              </div>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
                <div className="bg-[var(--chart-1)]" style={{ width: `${internalPct}%` }} />
                <div className="bg-[var(--chart-3)]" style={{ width: `${externalPct}%` }} />
              </div>
              <div className="flex justify-between text-[11px] tabular-nums text-muted-foreground">
                <span>Internal: {crawl.links.length} ({internalPct}%)</span>
                <span>External: {crawl.externalLinkCount} ({externalPct}%)</span>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-2 rounded-lg border p-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Code2 className="size-3.5 text-muted-foreground" />
                Structured data (JSON-LD)
              </span>
              {crawl.jsonLdTypes && crawl.jsonLdTypes.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {crawl.jsonLdTypes.map((type) => (
                    <Badge key={type} variant="outline" className="font-mono text-[11px]">
                      {type}
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No JSON-LD schema detected on this page.</p>
              )}
            </div>
          </div>

          <div className="grid gap-3 border-t pt-4 sm:grid-cols-3">
            <Stat icon={AlignLeft} label="Word count" value={crawl.wordCount.toLocaleString()} />
            <Stat
              icon={Clock3}
              label="Load time"
              value={`${crawl.loadTimeMs.toLocaleString()}ms`}
              tone={crawl.loadTimeMs > 2500 ? "warning" : undefined}
            />
            <Stat
              icon={ListTree}
              label="Keyword difficulty"
              value={keywordMetrics ? `${keywordMetrics.difficulty}/100` : "Data not found"}
              hint={
                keywordMetrics
                  ? `CPC $${keywordMetrics.cpc.toFixed(2)}${keywordMetrics.intent ? ` · ${keywordMetrics.intent} intent` : ""}`
                  : "DataForSEO unavailable for this run"
              }
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
