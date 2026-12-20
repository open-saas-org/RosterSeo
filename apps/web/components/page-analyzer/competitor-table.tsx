"use client";

import { useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, XAxis, YAxis } from "recharts";
import type { VariantProps } from "class-variance-authority";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge, badgeVariants } from "@/components/ui/badge";
import { ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { DataTable, createDataTableColumns, type DataTableColumnDef } from "@/components/data-table";
import { cn } from "@/lib/utils";
import type { CompetitorComparisonRow, CompetitorStrengthTier } from "@/components/page-analyzer/analysis";

const columnHelper = createDataTableColumns<CompetitorComparisonRow>();

const STRENGTH_TIER_META: Record<
  CompetitorStrengthTier,
  { label: string; variant: VariantProps<typeof badgeVariants>["variant"] }
> = {
  smaller: { label: "Smaller — easy target", variant: "success" },
  similar: { label: "Similar size — realistic", variant: "info" },
  bigger: { label: "Bigger — long-term", variant: "warning" },
  "much-bigger": { label: "Much bigger — unlikely soon", variant: "destructive" },
  unknown: { label: "Not sized", variant: "outline" },
};

const TIER_SORT_ORDER: Record<CompetitorStrengthTier, number> = {
  smaller: 0,
  similar: 1,
  bigger: 2,
  "much-bigger": 3,
  unknown: 4,
};

function formatCompact(value: number): string {
  return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

const columns: DataTableColumnDef<CompetitorComparisonRow>[] = [
  columnHelper.accessor("position", {
    header: "SERP #",
    cell: (ctx) => {
      const row = ctx.row.original;
      if (row.isTarget) {
        return row.position !== null ? (
          <Badge variant="success">Your page · #{row.position}</Badge>
        ) : (
          <Badge variant="secondary">Your page</Badge>
        );
      }
      return <span className="tabular-nums text-muted-foreground">#{row.position}</span>;
    },
  }),
  columnHelper.accessor("domain", {
    header: "Page",
    sortFn: "text",
    cell: (ctx) => {
      const row = ctx.row.original;
      return (
        <a
          href={row.url}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex max-w-xs items-center gap-1 truncate hover:underline"
          title={row.url}
        >
          <span className="truncate">{row.domain}</span>
          <ExternalLink className="size-3 shrink-0 text-muted-foreground" />
        </a>
      );
    },
  }),
  {
    id: "strengthTier",
    header: "How beatable",
    cell: (ctx) => {
      const row = ctx.row.original;
      if (row.isTarget) return <span className="text-muted-foreground">—</span>;
      const meta = STRENGTH_TIER_META[row.strengthTier ?? "unknown"];
      return <Badge variant={meta.variant}>{meta.label}</Badge>;
    },
  },
  {
    id: "domainRating",
    header: "Domain rating",
    cell: (ctx) => {
      const row = ctx.row.original;
      return row.domainRating !== undefined ? (
        <span className="tabular-nums">{row.domainRating}</span>
      ) : (
        <span className="text-muted-foreground">—</span>
      );
    },
  },
  {
    id: "estimatedMonthlyTraffic",
    header: "Est. traffic",
    cell: (ctx) => {
      const row = ctx.row.original;
      return row.estimatedMonthlyTraffic !== undefined ? (
        <span className="tabular-nums">{formatCompact(row.estimatedMonthlyTraffic)}</span>
      ) : (
        <span className="text-muted-foreground">—</span>
      );
    },
  },
  columnHelper.accessor("wordCount", {
    header: "Words",
    sortFn: "alphanumeric",
    cell: (ctx) => <span className="tabular-nums">{ctx.getValue().toLocaleString()}</span>,
  }),
  columnHelper.accessor("h1Count", {
    header: "H1s",
    sortFn: "alphanumeric",
    cell: (ctx) => <span className="tabular-nums">{ctx.getValue()}</span>,
  }),
  columnHelper.accessor("imagesMissingAlt", {
    header: "Missing alt",
    sortFn: "alphanumeric",
    cell: (ctx) => <span className="tabular-nums">{ctx.getValue()}</span>,
  }),
  columnHelper.accessor("loadTimeMs", {
    header: "Load time",
    sortFn: "alphanumeric",
    cell: (ctx) => <span className="tabular-nums">{ctx.getValue().toLocaleString()}ms</span>,
  }),
];

const wordCountChartConfig = {
  wordCount: { label: "Words", color: "var(--chart-1)" },
} satisfies ChartConfig;

const secondaryChartConfig = {
  value: { label: "Benchmark", color: "var(--chart-2)" },
} satisfies ChartConfig;

export function CompetitorTable({
  rows,
  targetKeyword,
}: {
  rows: CompetitorComparisonRow[];
  targetKeyword: string;
}) {
  const hasRealCompetitors = rows.some((r) => !r.isTarget);
  const hasSizing = rows.some((r) => !r.isTarget && r.strengthTier && r.strengthTier !== "unknown");
  const hasDrData = rows.some((r) => typeof r.domainRating === "number");
  const [secondaryMetric, setSecondaryMetric] = useState<"dr" | "speed">(hasDrData ? "dr" : "speed");

  const sortedRows = useMemo(
    () =>
      [...rows].sort((a, b) => {
        if (a.isTarget) return -1;
        if (b.isTarget) return 1;
        const tierDiff =
          TIER_SORT_ORDER[a.strengthTier ?? "unknown"] - TIER_SORT_ORDER[b.strengthTier ?? "unknown"];
        if (tierDiff !== 0) return tierDiff;
        return (a.position ?? 999) - (b.position ?? 999);
      }),
    [rows],
  );

  const chartRows = useMemo(() => {
    return [...rows]
      .sort((a, b) => {
        if (a.isTarget) return -1;
        if (b.isTarget) return 1;
        return (a.position ?? 999) - (b.position ?? 999);
      })
      .map((r) => ({
        label: r.isTarget ? "You" : `#${r.position ?? "?"}`,
        domain: r.domain,
        isTarget: r.isTarget,
        wordCount: r.wordCount,
        loadTimeMs: r.loadTimeMs,
        domainRating: r.domainRating ?? null,
      }));
  }, [rows]);

  const competitorsOnly = chartRows.filter((r) => !r.isTarget);
  const avgWords =
    competitorsOnly.length > 0
      ? Math.round(competitorsOnly.reduce((s, r) => s + r.wordCount, 0) / competitorsOnly.length)
      : 0;
  const secondaryData = chartRows
    .map((r) => ({
      ...r,
      value: secondaryMetric === "dr" ? (r.domainRating ?? 0) : r.loadTimeMs,
    }))
    .filter((r) => (secondaryMetric === "dr" ? r.domainRating !== null : true));
  const secondaryCompetitors = secondaryData.filter((r) => !r.isTarget);
  const secondaryAvg =
    secondaryCompetitors.length > 0
      ? Math.round(secondaryCompetitors.reduce((s, r) => s + r.value, 0) / secondaryCompetitors.length)
      : 0;

  return (
    <div className="flex flex-col gap-4">
      {hasRealCompetitors ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card size="sm">
            <CardHeader className="pb-1">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-sm font-semibold">Word count vs. top 10 SERP</CardTitle>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  Avg: {avgWords.toLocaleString()} words
                </span>
              </div>
              <CardDescription className="text-xs">
                Teal bar is your page. Dashed line marks the average competing page length.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-2">
              <ChartContainer config={wordCountChartConfig} className="h-[220px] w-full">
                <BarChart data={chartRows} margin={{ left: -12, right: 8, top: 10, bottom: 0 }}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                  <YAxis tickLine={false} axisLine={false} fontSize={11} />
                  <ReferenceLine
                    y={avgWords}
                    stroke="var(--muted-foreground)"
                    strokeDasharray="4 4"
                    strokeOpacity={0.7}
                  />
                  <ChartTooltip
                    cursor={{ fill: "var(--muted)", opacity: 0.4 }}
                    content={
                      <ChartTooltipContent
                        formatter={(value, _name, item) => {
                          const p = item.payload as { domain: string; isTarget: boolean };
                          return (
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-medium">{p.isTarget ? `${p.domain} (you)` : p.domain}</span>
                              <span className="tabular-nums font-semibold">
                                {Number(value).toLocaleString()} words
                              </span>
                            </div>
                          );
                        }}
                      />
                    }
                  />
                  <Bar dataKey="wordCount" radius={[4, 4, 0, 0]} maxBarSize={32} isAnimationActive={false}>
                    {chartRows.map((entry, idx) => (
                      <Cell
                        key={`${entry.domain}-${idx}`}
                        fill={entry.isTarget ? "var(--primary)" : "var(--chart-1)"}
                        fillOpacity={entry.isTarget ? 1 : 0.7}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ChartContainer>
            </CardContent>
          </Card>

          <Card size="sm">
            <CardHeader className="pb-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-sm font-semibold">
                  {secondaryMetric === "dr" ? "Domain rating benchmark" : "Load speed benchmark"}
                </CardTitle>
                <div className="flex items-center gap-1 rounded-md border bg-muted/40 p-0.5">
                  {hasDrData ? (
                    <button
                      type="button"
                      onClick={() => setSecondaryMetric("dr")}
                      className={cn(
                        "rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                        secondaryMetric === "dr"
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Domain rating
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setSecondaryMetric("speed")}
                    className={cn(
                      "rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                      secondaryMetric === "speed"
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Load speed
                  </button>
                </div>
              </div>
              <CardDescription className="text-xs">
                Avg: {secondaryMetric === "dr" ? `${secondaryAvg}/100` : `${secondaryAvg.toLocaleString()}ms`}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-2">
              <ChartContainer config={secondaryChartConfig} className="h-[220px] w-full">
                <BarChart data={secondaryData} margin={{ left: -12, right: 8, top: 10, bottom: 0 }}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                    domain={secondaryMetric === "dr" ? [0, 100] : [0, "auto"]}
                  />
                  <ReferenceLine
                    y={secondaryAvg}
                    stroke="var(--muted-foreground)"
                    strokeDasharray="4 4"
                    strokeOpacity={0.7}
                  />
                  <ChartTooltip
                    cursor={{ fill: "var(--muted)", opacity: 0.4 }}
                    content={
                      <ChartTooltipContent
                        formatter={(value, _name, item) => {
                          const p = item.payload as { domain: string; isTarget: boolean };
                          return (
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-medium">{p.isTarget ? `${p.domain} (you)` : p.domain}</span>
                              <span className="tabular-nums font-semibold">
                                {secondaryMetric === "dr"
                                  ? `DR ${value}`
                                  : `${Number(value).toLocaleString()}ms`}
                              </span>
                            </div>
                          );
                        }}
                      />
                    }
                  />
                  <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={32} isAnimationActive={false}>
                    {secondaryData.map((entry, idx) => (
                      <Cell
                        key={`${entry.domain}-${idx}`}
                        fill={entry.isTarget ? "var(--primary)" : "var(--chart-2)"}
                        fillOpacity={entry.isTarget ? 1 : 0.72}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ChartContainer>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <Card>
        <CardHeader className="border-b">
          <CardTitle>Your page vs. the top 10 SERP</CardTitle>
          <CardDescription>
            On-page signals and real domain-authority sizing for your page vs. every real page currently ranking for
            &ldquo;{targetKeyword}&rdquo;.
          </CardDescription>
          {hasSizing ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-muted-foreground">How beatable:</span>
              {(["smaller", "similar", "bigger", "much-bigger"] as const).map((tier) => (
                <Badge key={tier} variant={STRENGTH_TIER_META[tier].variant} className="text-xs">
                  {STRENGTH_TIER_META[tier].label}
                </Badge>
              ))}
            </div>
          ) : null}
        </CardHeader>
        <CardContent className="p-0">
          {!hasRealCompetitors ? (
            <p className="p-4 text-sm text-muted-foreground">
              No real SERP data available for this run - DataForSEO was unconfigured or the real call failed, so no
              competitor comparison could be built. Nothing below is fabricated.
            </p>
          ) : null}
          <DataTable
            columns={columns}
            data={sortedRows}
            pageSize={11}
            emptyMessage="No comparison data."
            bordered={false}
          />
        </CardContent>
      </Card>
    </div>
  );
}
