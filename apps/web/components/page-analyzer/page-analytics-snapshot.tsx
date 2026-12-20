"use client";

import Link from "next/link";
import { Bar, BarChart, Cell, XAxis, YAxis } from "recharts";
import {
  Search,
  TrendingUp,
  Plug,
  MousePointerClick,
  Eye,
  Percent,
  BarChart3,
  Users,
  FileText,
  Clock,
  type LucideIcon,
} from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { cn } from "@/lib/utils";
import type { PageAnalyzerGscMetrics, PageAnalyzerGa4Metrics } from "@/components/page-analyzer/analysis";
import { MetricCard } from "@/components/metric-card";

function EmptyNote({ status }: { status: "not_connected" | "no_data" | "error" }) {
  if (status === "not_connected") {
    return (
      <div className="flex items-center gap-2 rounded-lg border bg-muted/20 p-3 text-sm text-muted-foreground">
        <span>Not connected.</span>
        <Link
          href="/integrations"
          className={cn(buttonVariants({ size: "xs", variant: "outline" }), "ml-auto shrink-0 gap-1")}
        >
          <Plug className="size-3" />
          Connect
        </Link>
      </div>
    );
  }
  if (status === "no_data") {
    return (
      <p className="rounded-lg border bg-muted/20 p-3 text-sm text-muted-foreground">
        Connected — no data found for this exact URL in the last 28 days.
      </p>
    );
  }
  return (
    <p className="rounded-lg border bg-muted/20 p-3 text-sm text-muted-foreground">
      Data not found — the real API call failed. Re-run the analysis to retry.
    </p>
  );
}

function Section({
  icon: Icon,
  title,
  status,
  cards,
}: {
  icon: LucideIcon;
  title: string;
  status: "connected" | "not_connected" | "no_data" | "error";
  cards: { label: string; value: string; icon: LucideIcon }[];
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <Icon className="size-3.5 text-muted-foreground" />
        <h4 className="text-xs font-medium text-muted-foreground">{title}</h4>
      </div>
      {status === "connected" ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {cards.map((card) => (
            <MetricCard key={card.label} label={card.label} value={card.value} icon={card.icon} />
          ))}
        </div>
      ) : (
        <EmptyNote status={status} />
      )}
    </div>
  );
}

const queriesChartConfig = {
  clicks: {
    label: "Clicks",
    color: "var(--chart-1)",
  },
} satisfies ChartConfig;

function truncateQuery(q: string): string {
  return q.length > 26 ? `${q.slice(0, 25)}…` : q;
}

export function PageAnalyticsSnapshot({
  gsc,
  ga4,
}: {
  gsc?: PageAnalyzerGscMetrics;
  ga4?: PageAnalyzerGa4Metrics;
}) {
  const gscStatus = gsc?.status ?? "not_connected";
  const ga4Status = ga4?.status ?? "not_connected";
  const topQueries =
    gscStatus === "connected" && gsc?.topQueries && gsc.topQueries.length > 0
      ? [...gsc.topQueries]
          .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
          .slice(0, 6)
          .map((q) => ({
            ...q,
            label: truncateQuery(q.query),
            metricValue: q.clicks > 0 ? q.clicks : q.impressions,
          }))
      : [];
  const hasClicks = topQueries.some((q) => q.clicks > 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Section
          icon={Search}
          title="Search Console (last 28 days)"
          status={gscStatus}
          cards={[
            { label: "Clicks", value: (gsc?.totalClicks ?? 0).toLocaleString(), icon: MousePointerClick },
            { label: "Impressions", value: (gsc?.totalImpressions ?? 0).toLocaleString(), icon: Eye },
            { label: "CTR", value: `${((gsc?.avgCtr ?? 0) * 100).toFixed(1)}%`, icon: Percent },
            { label: "Avg. position", value: (gsc?.avgPosition ?? 0).toFixed(1), icon: BarChart3 },
          ]}
        />
        <Section
          icon={TrendingUp}
          title="Google Analytics (last 28 days)"
          status={ga4Status}
          cards={[
            { label: "Sessions", value: (ga4?.sessions ?? 0).toLocaleString(), icon: Users },
            { label: "Page views", value: (ga4?.screenPageViews ?? 0).toLocaleString(), icon: FileText },
            { label: "Engagement", value: `${((ga4?.engagementRate ?? 0) * 100).toFixed(0)}%`, icon: Percent },
            { label: "Avg. duration", value: `${Math.round(ga4?.averageSessionDuration ?? 0)}s`, icon: Clock },
          ]}
        />
      </div>

      {topQueries.length > 0 ? (
        <Card size="sm">
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-semibold">
              Top Search Console queries ({hasClicks ? "clicks" : "impressions"})
            </CardTitle>
            <CardDescription className="text-xs">
              Real queries driving traffic or impressions to this URL in the last 28 days.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2">
            <ChartContainer
              config={queriesChartConfig}
              className="w-full"
              style={{ height: Math.max(160, topQueries.length * 36) }}
            >
              <BarChart
                data={topQueries}
                layout="vertical"
                margin={{ left: 8, right: 20, top: 4, bottom: 4 }}
              >
                <XAxis type="number" hide />
                <YAxis
                  dataKey="label"
                  type="category"
                  tickLine={false}
                  axisLine={false}
                  width={160}
                  fontSize={12}
                />
                <ChartTooltip
                  cursor={{ fill: "var(--muted)", opacity: 0.4 }}
                  content={
                    <ChartTooltipContent
                      formatter={(_v, _name, item) => {
                        const row = item.payload as {
                          query: string;
                          clicks: number;
                          impressions: number;
                          ctr: number;
                          position: number;
                        };
                        return (
                          <div className="flex flex-col gap-0.5 text-xs">
                            <span className="font-semibold">{row.query}</span>
                            <span className="tabular-nums text-muted-foreground">
                              {row.clicks.toLocaleString()} clicks · {row.impressions.toLocaleString()} impr ·{" "}
                              {(row.ctr * 100).toFixed(1)}% CTR · Pos {row.position.toFixed(1)}
                            </span>
                          </div>
                        );
                      }}
                    />
                  }
                />
                <Bar dataKey="metricValue" radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false}>
                  {topQueries.map((entry, idx) => (
                    <Cell
                      key={entry.query}
                      fill={idx === 0 ? "var(--primary)" : "var(--chart-1)"}
                      fillOpacity={idx === 0 ? 1 : 0.72}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
