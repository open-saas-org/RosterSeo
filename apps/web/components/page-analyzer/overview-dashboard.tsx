"use client";

import { useId } from "react";
import { Bar, BarChart, Cell, Pie, PieChart, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { cn } from "@/lib/utils";
import type { FindingImpact, PageAnalyzerResult } from "@/components/page-analyzer/analysis";
import {
  computeCategoryScores,
  computeChecksBreakdown,
  computePageHealthScore,
  computeSerpCompetitorMix,
} from "@/components/page-analyzer/page-analyzer-metrics";

type DonutSlice = {
  key: string;
  label: string;
  value: number;
  color: string;
};

function DonutLegendCard({
  title,
  total,
  slices,
  subtitle,
}: {
  title: string;
  total: number;
  slices: DonutSlice[];
  subtitle?: string;
}) {
  const nonZero = slices.filter((s) => s.value > 0);
  const displaySlices =
    nonZero.length > 0 ? nonZero : [{ key: "empty", label: "None", value: 1, color: "var(--muted)" }];

  const chartConfig = Object.fromEntries(
    displaySlices.map((s) => [s.key, { label: s.label, color: s.color }]),
  ) satisfies ChartConfig;

  return (
    <Card size="sm" className="h-full">
      <CardHeader className="pb-1">
        <div className="flex items-baseline justify-between gap-2">
          <CardTitle className="flex items-baseline gap-2 text-sm font-semibold">
            <span>{title}</span>
            <span className="text-xs font-normal tabular-nums text-muted-foreground">
              {total.toLocaleString()}
            </span>
          </CardTitle>
          {subtitle ? <span className="text-[11px] text-muted-foreground">{subtitle}</span> : null}
        </div>
      </CardHeader>
      <CardContent className="flex items-center gap-4 pt-2">
        <ChartContainer config={chartConfig} className="aspect-square h-[112px] w-[112px] shrink-0">
          <PieChart>
            {nonZero.length > 0 ? <ChartTooltip content={<ChartTooltipContent hideLabel />} /> : null}
            <Pie
              data={displaySlices}
              dataKey="value"
              nameKey="key"
              innerRadius={33}
              outerRadius={50}
              strokeWidth={2}
              stroke="var(--card)"
              isAnimationActive={false}
            >
              {displaySlices.map((s) => (
                <Cell key={s.key} fill={s.color} />
              ))}
            </Pie>
          </PieChart>
        </ChartContainer>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {slices.map((s) => (
            <div key={s.key} className="flex items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: s.color }}
                  aria-hidden="true"
                />
                <span className="truncate text-muted-foreground">{s.label}</span>
              </div>
              <span className="shrink-0 font-semibold tabular-nums text-foreground">
                {s.value.toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

// 230-degree arc gauge with smooth red -> amber -> green gradient, matching
// modern site-audit health gauges while remaining crisp in light and dark mode.
function HealthArcGauge({
  score,
  grade,
  tone,
}: {
  score: number;
  grade: "Good" | "Medium" | "Poor";
  tone: "success" | "warning" | "destructive";
}) {
  const gradId = useId().replace(/:/g, "");
  const cx = 110;
  const cy = 104;
  const r = 80;
  const startDeg = 155;
  const sweepDeg = 230;

  function polar(angleDeg: number) {
    const rad = (angleDeg * Math.PI) / 180;
    return {
      x: cx + r * Math.cos(rad),
      y: cy + r * Math.sin(rad),
    };
  }

  function arcPath(start: number, end: number) {
    const s = polar(start);
    const e = polar(end);
    const largeArc = Math.abs(end - start) > 180 ? 1 : 0;
    return `M ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${e.x.toFixed(2)} ${e.y.toFixed(2)}`;
  }

  const clamped = Math.max(0, Math.min(100, score));
  const totalTrackPath = arcPath(startDeg, startDeg + sweepDeg);
  const progressEndDeg = startDeg + (sweepDeg * clamped) / 100;
  const progressPath = clamped > 0 ? arcPath(startDeg, progressEndDeg) : null;

  return (
    <div className="relative mx-auto flex w-full max-w-[240px] flex-col items-center">
      <svg viewBox="0 0 220 156" className="w-full overflow-visible" role="img" aria-label={`Page health score ${clamped} out of 100, ${grade}`}>
        <defs>
          <linearGradient id={`health-grad-${gradId}`} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#ef4444" />
            <stop offset="48%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#16a34a" />
          </linearGradient>
        </defs>
        <path
          d={totalTrackPath}
          fill="none"
          stroke="var(--muted)"
          strokeWidth={20}
          strokeLinecap="butt"
        />
        {progressPath ? (
          <path
            d={progressPath}
            fill="none"
            stroke={`url(#health-grad-${gradId})`}
            strokeWidth={20}
            strokeLinecap="butt"
          />
        ) : null}
      </svg>
      <div className="pointer-events-none -mt-[98px] flex flex-col items-center gap-1.5 pb-4">
        <span className="text-4xl font-bold tracking-tight tabular-nums text-foreground">{clamped}</span>
        <Badge variant={tone}>{grade}</Badge>
      </div>
    </div>
  );
}

const categoryChartConfig = {
  score: {
    label: "Category score",
    color: "var(--chart-1)",
  },
} satisfies ChartConfig;

export function OverviewDashboard({
  report,
  activeImpactFilter,
  onSelectImpactFilter,
}: {
  report: PageAnalyzerResult;
  activeImpactFilter: "All" | FindingImpact;
  onSelectImpactFilter: (impact: "All" | FindingImpact) => void;
}) {
  const { crawl, findings, keywordUsage, comparisonRows } = report;
  const health = computePageHealthScore(report);
  const categoryScores = computeCategoryScores(report);
  const checks = computeChecksBreakdown(report);
  const mix = computeSerpCompetitorMix(comparisonRows);

  const internalLinks = crawl.links.length;
  const externalLinks = crawl.externalLinkCount;
  const images = crawl.imageCount;
  const totalAssets = internalLinks + externalLinks + images;

  const highCount = findings.filter((f) => f.impact === "High").length;
  const mediumCount = findings.filter((f) => f.impact === "Medium").length;
  const lowCount = findings.filter((f) => f.impact === "Low").length;
  const maxIssueCount = Math.max(highCount, mediumCount, lowCount, 1);

  const issueRows: Array<{
    impact: FindingImpact;
    label: string;
    count: number;
    barClass: string;
  }> = [
    { impact: "High", label: "High impact", count: highCount, barClass: "bg-destructive" },
    { impact: "Medium", label: "Medium", count: mediumCount, barClass: "bg-warning" },
    { impact: "Low", label: "Low impact", count: lowCount, barClass: "bg-info" },
  ];

  const kwPlaced = keywordUsage
    ? [keywordUsage.inTitle, keywordUsage.inMetaDescription, keywordUsage.inH1, keywordUsage.inUrl].filter(Boolean)
        .length
    : 0;

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Left column: Assets & Check Health donuts */}
      <div className="flex flex-col gap-4 lg:col-span-4">
        <DonutLegendCard
          title="Page assets & links"
          total={totalAssets}
          slices={[
            { key: "internal", label: "Internal links", value: internalLinks, color: "var(--chart-1)" },
            { key: "external", label: "External links", value: externalLinks, color: "var(--chart-3)" },
            { key: "images", label: "Images", value: images, color: "var(--chart-4)" },
          ]}
        />
        <DonutLegendCard
          title="Check health"
          total={checks.total}
          slices={[
            { key: "passed", label: "Passed", value: checks.passed, color: "var(--success)" },
            { key: "warnings", label: "Warnings", value: checks.warnings, color: "var(--warning)" },
            { key: "errors", label: "Errors", value: checks.errors, color: "var(--destructive)" },
          ]}
        />
      </div>

      {/* Center hero column: Health Score arc gauge + category bar chart */}
      <Card size="sm" className="flex h-full flex-col justify-between lg:col-span-4">
        <CardHeader className="pb-0">
          <CardTitle className="text-sm font-semibold">Health Score</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col justify-between gap-3 pt-1">
          <div className="flex flex-col items-center">
            <HealthArcGauge score={health.score} grade={health.grade} tone={health.tone} />
            <p className="max-w-[260px] text-center text-xs leading-relaxed text-muted-foreground">
              Reflects passed technical, content, structure, and indexability checks on this page.
            </p>
          </div>
          <div className="pt-1">
            <ChartContainer config={categoryChartConfig} className="h-[108px] w-full">
              <BarChart data={categoryScores} margin={{ left: -24, right: 4, top: 8, bottom: 0 }}>
                <XAxis
                  dataKey="shortLabel"
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  tickMargin={6}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 50, 100]}
                  tickLine={false}
                  axisLine={false}
                  fontSize={10}
                />
                <ChartTooltip
                  cursor={{ fill: "var(--muted)", opacity: 0.4 }}
                  content={
                    <ChartTooltipContent
                      formatter={(value, _name, item) => {
                        const payload = item.payload as { category: string; issueCount: number };
                        return (
                          <div className="flex items-center gap-2">
                            <span className="font-medium">{payload.category}</span>
                            <span className="tabular-nums font-semibold">{value}/100</span>
                            <span className="text-muted-foreground">
                              ({payload.issueCount} {payload.issueCount === 1 ? "issue" : "issues"})
                            </span>
                          </div>
                        );
                      }}
                    />
                  }
                />
                <Bar dataKey="score" radius={[4, 4, 0, 0]} maxBarSize={34} isAnimationActive={false}>
                  {categoryScores.map((entry) => (
                    <Cell
                      key={entry.category}
                      fill={
                        entry.score >= 80
                          ? "var(--success)"
                          : entry.score >= 50
                            ? "var(--warning)"
                            : "var(--destructive)"
                      }
                      fillOpacity={0.85}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ChartContainer>
          </div>
        </CardContent>
      </Card>

      {/* Right column: Interactive Issues horizontal bars + SERP / Keyword donut */}
      <div className="flex flex-col gap-4 lg:col-span-4">
        <Card size="sm" className="h-full">
          <CardHeader className="pb-1">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-baseline gap-2 text-sm font-semibold">
                <span>Issues</span>
                <span className="text-xs font-normal tabular-nums text-muted-foreground">{findings.length}</span>
              </CardTitle>
              {activeImpactFilter !== "All" ? (
                <button
                  type="button"
                  onClick={() => onSelectImpactFilter("All")}
                  className="text-[11px] font-medium text-primary hover:underline"
                >
                  Clear filter
                </button>
              ) : (
                <span className="text-[11px] text-muted-foreground">Click to filter</span>
              )}
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 pt-3">
            {issueRows.map((row) => {
              const isSelected = activeImpactFilter === row.impact;
              const widthPct = row.count === 0 ? 0 : Math.max(8, Math.round((row.count / maxIssueCount) * 100));
              return (
                <button
                  key={row.impact}
                  type="button"
                  onClick={() => onSelectImpactFilter(isSelected ? "All" : row.impact)}
                  className={cn(
                    "grid w-full grid-cols-[84px_28px_1fr] items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted/60",
                    isSelected && "bg-muted ring-1 ring-border",
                  )}
                >
                  <span className="truncate text-muted-foreground">{row.label}</span>
                  <span className="text-right font-semibold tabular-nums text-foreground">{row.count}</span>
                  <div className="h-4 w-full overflow-hidden rounded-[3px] bg-muted/60">
                    <div
                      className={cn("h-full rounded-[3px] transition-all duration-300", row.barClass)}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </CardContent>
        </Card>

        {mix.hasSizing ? (
          <DonutLegendCard
            title="SERP landscape"
            total={mix.beatable + mix.stronger + mix.unknown}
            slices={[
              { key: "beatable", label: "Beatable", value: mix.beatable, color: "var(--success)" },
              { key: "stronger", label: "Stronger", value: mix.stronger, color: "var(--destructive)" },
              { key: "unknown", label: "Not sized", value: mix.unknown, color: "var(--muted-foreground)" },
            ]}
          />
        ) : (
          <DonutLegendCard
            title="Keyword placement"
            total={keywordUsage ? 4 : 0}
            subtitle={keywordUsage ? `${keywordUsage.densityPercent}% density` : "Unavailable"}
            slices={[
              { key: "placed", label: "Placed", value: kwPlaced, color: "var(--success)" },
              {
                key: "missing",
                label: "Missing",
                value: keywordUsage ? 4 - kwPlaced : 0,
                color: "var(--warning)",
              },
            ]}
          />
        )}
      </div>
    </div>
  );
}
