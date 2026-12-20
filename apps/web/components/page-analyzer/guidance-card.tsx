"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  MessageSquareText,
  Search,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ReferenceArea,
  Scatter,
  ScatterChart,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type { SuggestedPrompt } from "@rosterseo/ai-visibility";
import type { KeywordMetrics } from "@rosterseo/dataforseo";
import type { PageAnalysisAiSuggestions } from "@/components/page-analyzer/analysis";
import {
  buildPlaybookActions,
  computeTrendDeltaPercent,
  formatPlaybookMarkdown,
  isQuickWinKeyword,
  scoreKeywordOpportunity,
  summarizePlaybookPriorities,
  type PlaybookAction,
  type PlaybookPriority,
  type PlaybookTrack,
} from "@/components/page-analyzer/guidance-metrics";

const PRIORITY_VARIANT: Record<PlaybookPriority, "destructive" | "warning" | "success"> = {
  high: "destructive",
  medium: "warning",
  low: "success",
};

const PRIORITY_BORDER: Record<PlaybookPriority, string> = {
  high: "border-l-destructive",
  medium: "border-l-warning",
  low: "border-l-success",
};

const PRIORITY_BAR: Record<PlaybookPriority, string> = {
  high: "bg-destructive",
  medium: "bg-warning",
  low: "bg-success",
};

type KeywordSort = "score" | "volume" | "difficulty" | "cpc";

function CompletionRing({ done, total }: { done: number; total: number }) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const r = 24;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (pct / 100) * circumference;

  return (
    <div className="relative size-14 shrink-0">
      <svg viewBox="0 0 60 60" className="size-14 -rotate-90" aria-hidden="true">
        <circle cx="30" cy="30" r={r} fill="none" stroke="var(--muted)" strokeWidth="6" />
        <circle
          cx="30"
          cy="30"
          r={r}
          fill="none"
          stroke={pct === 100 ? "var(--success)" : "var(--primary)"}
          strokeWidth="6"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-xs font-bold tabular-nums">
        {pct}%
      </span>
    </div>
  );
}

function TrendSparkline({ trend }: { trend: number[] }) {
  const valid = Array.isArray(trend) ? trend.filter((n) => typeof n === "number" && Number.isFinite(n)) : [];
  if (valid.length < 2) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }

  const width = 84;
  const height = 24;
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const span = max - min || 1;
  const pts = valid.map((val, i) => {
    const x = (i / (valid.length - 1)) * (width - 4) + 2;
    const y = height - 3 - ((val - min) / span) * (height - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const areaPoints = `2,${height - 2} ${pts.join(" ")} ${width - 2},${height - 2}`;
  const delta = computeTrendDeltaPercent(valid);
  const rising = delta !== null && delta >= 0;
  const stroke = delta === null ? "var(--chart-1)" : rising ? "var(--success)" : "var(--destructive)";

  return (
    <div className="flex items-center justify-end gap-2">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-6 w-[84px] shrink-0" aria-hidden="true">
        <polygon points={areaPoints} fill={stroke} fillOpacity={0.14} />
        <polyline points={pts.join(" ")} fill="none" stroke={stroke} strokeWidth={1.6} strokeLinejoin="round" />
      </svg>
      {delta !== null ? (
        <span
          className={cn(
            "inline-flex w-12 items-center justify-end gap-0.5 text-[11px] font-medium tabular-nums",
            rising ? "text-success" : "text-destructive",
          )}
        >
          {rising ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
          {delta > 0 ? `+${delta}%` : `${delta}%`}
        </span>
      ) : null}
    </div>
  );
}

function StrategyMixDonut({
  seoCount,
  aiCount,
  promptCount,
}: {
  seoCount: number;
  aiCount: number;
  promptCount: number;
}) {
  const total = seoCount + aiCount + promptCount;
  const slices = [
    { key: "seo", label: "Google SEO", value: seoCount, color: "var(--chart-1)" },
    { key: "ai", label: "AI search", value: aiCount, color: "var(--ai-accent)" },
    { key: "prompts", label: "Prompts", value: promptCount, color: "var(--lavender)" },
  ];
  const nonZero = slices.filter((s) => s.value > 0);
  const chartData =
    nonZero.length > 0 ? nonZero : [{ key: "empty", label: "None", value: 1, color: "var(--muted)" }];
  const chartConfig = Object.fromEntries(
    chartData.map((s) => [s.key, { label: s.label, color: s.color }]),
  ) satisfies ChartConfig;

  return (
    <Card size="sm" className="h-full">
      <CardHeader className="pb-1">
        <CardTitle className="flex items-baseline gap-2 text-sm font-semibold">
          <span>Strategy mix</span>
          <span className="text-xs font-normal tabular-nums text-muted-foreground">{total} items</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex items-center gap-4 pt-2">
        <ChartContainer config={chartConfig} className="aspect-square h-[116px] w-[116px] shrink-0">
          <PieChart>
            {nonZero.length > 0 ? <ChartTooltip content={<ChartTooltipContent hideLabel />} /> : null}
            <Pie
              data={chartData}
              dataKey="value"
              nameKey="key"
              innerRadius={34}
              outerRadius={52}
              strokeWidth={2}
              stroke="var(--card)"
              isAnimationActive={false}
            >
              {chartData.map((s) => (
                <Cell key={s.key} fill={s.color} />
              ))}
            </Pie>
          </PieChart>
        </ChartContainer>
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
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
              <span className="shrink-0 font-semibold tabular-nums">{s.value}</span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

const scatterChartConfig = {
  keyword: { label: "Keyword", color: "var(--chart-1)" },
} satisfies ChartConfig;

function KeywordOpportunityMatrix({
  keywords,
  selectedKeyword,
  onSelectKeyword,
}: {
  keywords: KeywordMetrics[];
  selectedKeyword: string | null;
  onSelectKeyword: (keyword: string) => void;
}) {
  const points = useMemo(
    () =>
      keywords.map((k) => ({
        keyword: k.keyword,
        difficulty: k.difficulty,
        searchVolume: k.searchVolume,
        cpc: k.cpc,
        intent: k.intent,
        quickWin: isQuickWinKeyword(k),
      })),
    [keywords],
  );

  return (
    <Card size="sm" className="h-full">
      <CardHeader className="pb-1">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm font-semibold">Opportunity matrix</CardTitle>
          <span className="text-[11px] text-success">Shaded = quick wins</span>
        </div>
      </CardHeader>
      <CardContent className="pt-1">
        <ChartContainer config={scatterChartConfig} className="h-[140px] w-full">
          <ScatterChart margin={{ top: 8, right: 12, bottom: 4, left: -16 }}>
            <CartesianGrid strokeDasharray="3 3" opacity={0.45} />
            <ReferenceArea x1={0} x2={40} fill="var(--success)" fillOpacity={0.08} />
            <XAxis
              type="number"
              dataKey="difficulty"
              domain={[0, 100]}
              tickLine={false}
              axisLine={false}
              fontSize={10}
              name="Difficulty"
            />
            <YAxis
              type="number"
              dataKey="searchVolume"
              tickLine={false}
              axisLine={false}
              fontSize={10}
              name="Volume"
            />
            <ZAxis range={[64, 180]} />
            <ChartTooltip
              cursor={{ strokeDasharray: "3 3" }}
              content={
                <ChartTooltipContent
                  formatter={(_v, _name, item) => {
                    const p = item.payload as {
                      keyword: string;
                      searchVolume: number;
                      difficulty: number;
                      cpc: number;
                      intent: string | null;
                    };
                    return (
                      <div className="flex flex-col gap-0.5 text-xs">
                        <span className="font-semibold">{p.keyword}</span>
                        <span className="tabular-nums text-muted-foreground">
                          Vol {p.searchVolume.toLocaleString()} · KD {p.difficulty}/100 · ${p.cpc.toFixed(2)}
                          {p.intent ? ` · ${p.intent}` : ""}
                        </span>
                      </div>
                    );
                  }}
                />
              }
            />
            <Scatter
              data={points}
              isAnimationActive={false}
              onClick={(entry) => {
                const payload = entry as { keyword?: string };
                if (payload?.keyword) onSelectKeyword(payload.keyword);
              }}
              className="cursor-pointer"
            >
              {points.map((pt) => {
                const isSelected = selectedKeyword === pt.keyword;
                const fill = pt.quickWin
                  ? "var(--success)"
                  : pt.difficulty <= 65
                    ? "var(--warning)"
                    : "var(--destructive)";
                return (
                  <Cell
                    key={pt.keyword}
                    fill={fill}
                    stroke={isSelected ? "var(--foreground)" : "var(--card)"}
                    strokeWidth={isSelected ? 2.5 : 1.5}
                  />
                );
              })}
            </Scatter>
          </ScatterChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}

function PlaybookActionCard({
  action,
  completed,
  expanded,
  onToggleComplete,
  onToggleExpand,
}: {
  action: PlaybookAction;
  completed: boolean;
  expanded: boolean;
  onToggleComplete: () => void;
  onToggleExpand: () => void;
}) {
  const filled = action.priority === "high" ? 3 : action.priority === "medium" ? 2 : 1;
  const meterClass = PRIORITY_BAR[action.priority];

  return (
    <div
      className={cn(
        "rounded-lg border border-l-[3px] bg-card transition-all",
        PRIORITY_BORDER[action.priority],
        completed && "opacity-65 bg-muted/20",
      )}
    >
      <div className="flex items-start gap-3 p-3.5">
        <button
          type="button"
          onClick={onToggleComplete}
          aria-label={completed ? `Mark "${action.title}" incomplete` : `Mark "${action.title}" complete`}
          className={cn(
            "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors",
            completed
              ? "border-success bg-success text-white"
              : "border-border bg-background hover:border-primary",
          )}
        >
          {completed ? <Check className="size-3.5" /> : null}
        </button>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onToggleExpand}
            className="flex w-full items-start justify-between gap-2 text-left"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant={action.track === "seo" ? "info" : "ai"}
                  className="gap-1 text-[10px] font-medium"
                >
                  {action.track === "seo" ? <Search className="size-2.5" /> : <Bot className="size-2.5" />}
                  {action.track === "seo" ? "Google SEO" : "AI Answers"}
                </Badge>
                <Badge variant={PRIORITY_VARIANT[action.priority]} className="capitalize text-[10px]">
                  {action.priority}
                </Badge>
                <span className="ml-0.5 inline-flex items-center gap-0.5" aria-hidden="true">
                  {[1, 2, 3].map((slot) => (
                    <span
                      key={slot}
                      className={cn("h-2 w-1 rounded-[1px]", slot <= filled ? meterClass : "bg-muted")}
                    />
                  ))}
                </span>
              </div>
              <p className={cn("text-sm font-medium leading-snug", completed && "line-through text-muted-foreground")}>
                {action.title}
              </p>
            </div>
            {expanded ? (
              <ChevronUp className="mt-1 size-4 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronDown className="mt-1 size-4 shrink-0 text-muted-foreground" />
            )}
          </button>

          {expanded ? (
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{action.why}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function KeywordOpportunitiesStudio({
  keywords,
  selectedKeyword,
  onSelectKeyword,
}: {
  keywords: KeywordMetrics[];
  selectedKeyword: string | null;
  onSelectKeyword: (keyword: string) => void;
}) {
  const [sortBy, setSortBy] = useState<KeywordSort>("score");

  const maxVolume = useMemo(
    () => Math.max(...keywords.map((k) => k.searchVolume), 1),
    [keywords],
  );

  const sorted = useMemo(() => {
    const copy = [...keywords];
    if (sortBy === "score") return copy.sort((a, b) => scoreKeywordOpportunity(b) - scoreKeywordOpportunity(a));
    if (sortBy === "volume") return copy.sort((a, b) => b.searchVolume - a.searchVolume);
    if (sortBy === "difficulty") return copy.sort((a, b) => a.difficulty - b.difficulty);
    return copy.sort((a, b) => b.cpc - a.cpc);
  }, [keywords, sortBy]);

  if (keywords.length === 0) return null;

  return (
    <Card size="sm">
      <CardHeader className="gap-3 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Target className="size-4 text-seo" />
              Keyword opportunities
              <Badge variant="secondary" className="tabular-nums">
                {keywords.length}
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs">
              Real DataForSEO metrics and 12-month search trends. Click a dot in the matrix above to highlight a keyword.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-md border bg-muted/40 p-0.5">
            {(
              [
                { id: "score", label: "Best opportunity" },
                { id: "volume", label: "Volume" },
                { id: "difficulty", label: "Easiest" },
                { id: "cpc", label: "CPC" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSortBy(opt.id)}
                className={cn(
                  "rounded px-2 py-1 text-[11px] font-medium transition-colors",
                  sortBy === opt.id
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto border-t">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 text-left font-medium">Keyword</th>
                <th className="px-3 py-2.5 text-right font-medium">12m trend</th>
                <th className="px-3 py-2.5 text-left font-medium">Volume</th>
                <th className="px-3 py-2.5 text-left font-medium">Difficulty</th>
                <th className="px-4 py-2.5 text-right font-medium">CPC</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((k) => {
                const isSelected = selectedKeyword === k.keyword;
                const quickWin = isQuickWinKeyword(k);
                const volPct = Math.max(4, Math.round((k.searchVolume / maxVolume) * 100));
                const diffClass =
                  k.difficulty <= 35 ? "bg-success" : k.difficulty <= 65 ? "bg-warning" : "bg-destructive";
                return (
                  <tr
                    key={k.keyword}
                    id={`kw-row-${k.keyword.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`}
                    onClick={() => onSelectKeyword(k.keyword)}
                    className={cn(
                      "cursor-pointer border-t transition-colors hover:bg-muted/40",
                      isSelected && "bg-primary/5 ring-1 ring-inset ring-primary/30",
                    )}
                  >
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-foreground">{k.keyword}</span>
                        {quickWin ? <Badge variant="success" className="text-[10px]">Quick win</Badge> : null}
                        {k.intent ? (
                          <Badge variant="outline" className="capitalize text-[10px] font-normal">
                            {k.intent}
                          </Badge>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <TrendSparkline trend={k.trend} />
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex min-w-[110px] items-center gap-2">
                        <span className="w-12 text-xs font-semibold tabular-nums">
                          {k.searchVolume.toLocaleString()}
                        </span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${volPct}%` }} />
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex min-w-[110px] items-center gap-2">
                        <span className="w-10 text-xs font-semibold tabular-nums">{k.difficulty}</span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className={cn("h-full rounded-full", diffClass)}
                            style={{ width: `${Math.max(4, Math.min(100, k.difficulty))}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs font-medium tabular-nums">
                      ${k.cpc.toFixed(2)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

function PromptSuggestionsDeck({
  prompts,
  projectId,
  tracked,
  pendingIndex,
  isBulkTracking,
  onTrackOne,
  onTrackAll,
}: {
  prompts: SuggestedPrompt[];
  projectId: string;
  tracked: Set<number>;
  pendingIndex: number | null;
  isBulkTracking: boolean;
  onTrackOne: (index: number, text: string) => void;
  onTrackAll: () => void;
}) {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  if (prompts.length === 0) return null;

  const remaining = prompts.length - tracked.size;
  const pct = Math.round((tracked.size / prompts.length) * 100);

  async function copyPrompt(idx: number, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1500);
    } catch {
      // Clipboard unavailable.
    }
  }

  return (
    <Card size="sm">
      <CardHeader className="gap-3 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <MessageSquareText className="size-4 text-lavender" />
              AI Overview & LLM prompts
              <Badge variant="secondary" className="tabular-nums">
                {tracked.size}/{prompts.length} tracked
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs">
              Track these prompts in AI Visibility to monitor whether ChatGPT, Gemini, and Perplexity cite this page.
            </CardDescription>
          </div>
          {remaining > 0 ? (
            <Button size="xs" variant="outline" onClick={onTrackAll} disabled={isBulkTracking || !projectId}>
              {isBulkTracking ? <Loader2 className="animate-spin" /> : <Sparkles />}
              Track all ({remaining})
            </Button>
          ) : (
            <Badge variant="success" className="gap-1">
              <Check className="size-3" /> All tracked
            </Badge>
          )}
        </div>
        <Progress value={pct} />
      </CardHeader>
      <CardContent className="grid gap-3 md:grid-cols-2">
        {prompts.map((p, i) => {
          const isTracked = tracked.has(i);
          const isPending = pendingIndex === i;
          return (
            <div
              key={`${p.text}-${i}`}
              className={cn(
                "flex flex-col justify-between gap-3 rounded-lg border p-3.5 transition-colors",
                isTracked && "border-success/30 bg-success/[0.03]",
              )}
            >
              <div className="space-y-1">
                <p className="text-sm font-medium leading-snug text-foreground">&ldquo;{p.text}&rdquo;</p>
                <p className="text-xs leading-relaxed text-muted-foreground">{p.rationale}</p>
              </div>
              <div className="flex items-center justify-end gap-2">
                <Button size="xs" variant="ghost" onClick={() => copyPrompt(i, p.text)}>
                  {copiedIdx === i ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
                  {copiedIdx === i ? "Copied" : "Copy"}
                </Button>
                <Button
                  size="xs"
                  variant={isTracked ? "success" : "outline"}
                  disabled={isTracked || isPending || isBulkTracking}
                  onClick={() => onTrackOne(i, p.text)}
                >
                  {isTracked ? (
                    <Check className="size-3" />
                  ) : isPending ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : null}
                  {isTracked ? "Tracked" : "Track prompt"}
                </Button>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function LegacyGuidanceSection({
  icon: Icon,
  title,
  text,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  text: string;
}) {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Icon className="size-4 text-muted-foreground" />
        <h4 className="font-medium">{title}</h4>
      </div>
      <ul className="flex list-disc flex-col gap-1.5 pl-6 text-sm text-muted-foreground">
        {lines.map((line, i) => (
          <li key={i}>{line.replace(/^[-*]\s*/, "")}</li>
        ))}
      </ul>
    </div>
  );
}

export function GuidanceCard({
  projectId,
  reportId,
  aiSuggestions,
  aiUnavailableReason,
  legacyRankingGuidance,
  legacyAiVisibilityGuidance,
}: {
  projectId: string;
  reportId?: string;
  aiSuggestions?: PageAnalysisAiSuggestions | null;
  aiUnavailableReason?: "not_configured" | "failed";
  legacyRankingGuidance?: string | null;
  legacyAiVisibilityGuidance?: string | null;
}) {
  const storageKey = reportId ? `rosterseo:pa-ai-done:${reportId}` : null;

  const actions = useMemo(
    () => (aiSuggestions ? buildPlaybookActions(aiSuggestions) : []),
    [aiSuggestions],
  );
  const summary = useMemo(() => summarizePlaybookPriorities(actions), [actions]);

  const [completedIds, setCompletedIds] = useState<Set<string>>(new Set());
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(actions.filter((a) => a.priority === "high").map((a) => a.id)),
  );
  const [trackFilter, setTrackFilter] = useState<"all" | PlaybookTrack>("all");
  const [priorityFilter, setPriorityFilter] = useState<"all" | PlaybookPriority>("all");
  const [hideCompleted, setHideCompleted] = useState(false);
  const [selectedKeyword, setSelectedKeyword] = useState<string | null>(null);
  const [copiedPlaybook, setCopiedPlaybook] = useState(false);

  const [trackedPrompts, setTrackedPrompts] = useState<Set<number>>(new Set());
  const [pendingPromptIdx, setPendingPromptIdx] = useState<number | null>(null);
  const [isBulkTracking, setIsBulkTracking] = useState(false);

  useEffect(() => {
    if (!storageKey) return;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        setCompletedIds(new Set(parsed.filter((v): v is string => typeof v === "string")));
      }
    } catch {
      // Ignore invalid localStorage data.
    }
  }, [storageKey]);

  function toggleActionComplete(id: string) {
    setCompletedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      if (storageKey) {
        try {
          window.localStorage.setItem(storageKey, JSON.stringify([...next]));
        } catch {
          // Ignore quota errors.
        }
      }
      return next;
    });
  }

  function toggleActionExpanded(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleCopyPlaybook() {
    try {
      await navigator.clipboard.writeText(formatPlaybookMarkdown(actions, completedIds));
      setCopiedPlaybook(true);
      setTimeout(() => setCopiedPlaybook(false), 1800);
    } catch {
      // Clipboard unavailable.
    }
  }

  async function trackPrompt(index: number, text: string) {
    setPendingPromptIdx(index);
    try {
      const res = await fetch(`/api/projects/${projectId}/ai-visibility`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ promptText: text }),
      });
      if (res.ok) setTrackedPrompts((prev) => new Set(prev).add(index));
    } finally {
      setPendingPromptIdx(null);
    }
  }

  async function trackAllPrompts() {
    if (!aiSuggestions) return;
    setIsBulkTracking(true);
    try {
      for (let i = 0; i < aiSuggestions.suggestedPrompts.length; i++) {
        if (trackedPrompts.has(i)) continue;
        const prompt = aiSuggestions.suggestedPrompts[i]!;
        setPendingPromptIdx(i);
        const res = await fetch(`/api/projects/${projectId}/ai-visibility`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ promptText: prompt.text }),
        });
        if (res.ok) {
          setTrackedPrompts((prev) => new Set(prev).add(i));
        }
      }
    } finally {
      setPendingPromptIdx(null);
      setIsBulkTracking(false);
    }
  }

  function handleSelectKeyword(kw: string) {
    setSelectedKeyword((prev) => (prev === kw ? null : kw));
    const el = document.getElementById(`kw-row-${kw.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`);
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  const filteredActions = useMemo(
    () =>
      actions.filter((a) => {
        if (trackFilter !== "all" && a.track !== trackFilter) return false;
        if (priorityFilter !== "all" && a.priority !== priorityFilter) return false;
        if (hideCompleted && completedIds.has(a.id)) return false;
        return true;
      }),
    [actions, trackFilter, priorityFilter, hideCompleted, completedIds],
  );

  const hasStructured = !!aiSuggestions;
  const hasLegacy = !hasStructured && !!(legacyRankingGuidance || legacyAiVisibilityGuidance);
  const doneCount = actions.filter((a) => completedIds.has(a.id)).length;
  const maxPriorityCount = Math.max(summary.high, summary.medium, summary.low, 1);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <Sparkles className="size-4 text-ai-accent" />
            AI strategy & guidance
          </h3>
          <p className="text-xs text-muted-foreground">
            Interactive action playbook, keyword opportunity matrix, and LLM prompts grounded in real crawl & SERP data.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {aiSuggestions?.model ? (
            <Badge variant="secondary">OpenRouter · {aiSuggestions.model}</Badge>
          ) : null}
          {hasStructured && actions.length > 0 ? (
            <Button variant="outline" size="xs" onClick={handleCopyPlaybook}>
              {copiedPlaybook ? <Check className="text-success" /> : <Copy />}
              {copiedPlaybook ? "Copied playbook" : "Copy playbook"}
            </Button>
          ) : null}
        </div>
      </div>

      {hasStructured ? (
        <>
          {/* Visual Bento Summary */}
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <StrategyMixDonut
                seoCount={summary.seoCount}
                aiCount={summary.aiCount}
                promptCount={aiSuggestions.suggestedPrompts.length}
              />
            </div>

            <Card size="sm" className="h-full lg:col-span-4">
              <CardHeader className="pb-1">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm font-semibold">Priority & progress</CardTitle>
                  {priorityFilter !== "all" ? (
                    <button
                      type="button"
                      onClick={() => setPriorityFilter("all")}
                      className="text-[11px] font-medium text-primary hover:underline"
                    >
                      Clear
                    </button>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Click to filter</span>
                  )}
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 pt-2">
                <div className="flex items-center gap-3">
                  <CompletionRing done={doneCount} total={summary.total} />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-xs font-semibold tabular-nums text-foreground">
                      {doneCount} of {summary.total} completed
                    </p>
                    <Progress value={summary.total > 0 ? Math.round((doneCount / summary.total) * 100) : 0} />
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  {(
                    [
                      { key: "high", label: "High", count: summary.high, bar: "bg-destructive" },
                      { key: "medium", label: "Medium", count: summary.medium, bar: "bg-warning" },
                      { key: "low", label: "Low", count: summary.low, bar: "bg-success" },
                    ] as const
                  ).map((row) => {
                    const widthPct = row.count === 0 ? 0 : Math.max(8, Math.round((row.count / maxPriorityCount) * 100));
                    const active = priorityFilter === row.key;
                    return (
                      <button
                        key={row.key}
                        type="button"
                        onClick={() => setPriorityFilter(active ? "all" : row.key)}
                        className={cn(
                          "grid w-full grid-cols-[54px_22px_1fr] items-center gap-2 rounded px-1.5 py-1 text-left text-xs transition-colors hover:bg-muted/60",
                          active && "bg-muted ring-1 ring-border",
                        )}
                      >
                        <span className="text-muted-foreground">{row.label}</span>
                        <span className="text-right font-semibold tabular-nums">{row.count}</span>
                        <div className="h-2.5 overflow-hidden rounded-[2px] bg-muted/70">
                          <div className={cn("h-full rounded-[2px]", row.bar)} style={{ width: `${widthPct}%` }} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            <div className="lg:col-span-4">
              {aiSuggestions.keywordOpportunities.length > 0 ? (
                <KeywordOpportunityMatrix
                  keywords={aiSuggestions.keywordOpportunities}
                  selectedKeyword={selectedKeyword}
                  onSelectKeyword={handleSelectKeyword}
                />
              ) : (
                <Card size="sm" className="h-full">
                  <CardHeader className="pb-1">
                    <CardTitle className="text-sm font-semibold">AI visibility tracking</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col items-start justify-between gap-3 pt-2">
                    <div className="flex items-center gap-3">
                      <CompletionRing
                        done={trackedPrompts.size}
                        total={aiSuggestions.suggestedPrompts.length}
                      />
                      <div className="space-y-0.5 text-xs">
                        <p className="font-semibold text-foreground">
                          {trackedPrompts.size} / {aiSuggestions.suggestedPrompts.length} prompts tracked
                        </p>
                        <p className="text-muted-foreground">
                          Monitor citations in ChatGPT, Gemini & Perplexity.
                        </p>
                      </div>
                    </div>
                    {aiSuggestions.suggestedPrompts.length > trackedPrompts.size ? (
                      <Button size="xs" variant="outline" onClick={trackAllPrompts} disabled={isBulkTracking}>
                        {isBulkTracking ? <Loader2 className="animate-spin" /> : <Sparkles />}
                        Track all prompts
                      </Button>
                    ) : null}
                  </CardContent>
                </Card>
              )}
            </div>
          </div>

          {/* Interactive Playbook */}
          <Card size="sm">
            <CardHeader className="gap-3 pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "all", label: "All actions", count: summary.total },
                      { id: "seo", label: "Google SEO", count: summary.seoCount },
                      { id: "ai", label: "AI Answers", count: summary.aiCount },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setTrackFilter(tab.id)}
                      className={cn(
                        "inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors",
                        trackFilter === tab.id
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      <span>{tab.label}</span>
                      <span className={cn("tabular-nums", trackFilter === tab.id ? "opacity-80" : "text-muted-foreground")}>
                        {tab.count}
                      </span>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setHideCompleted((v) => !v)}
                  className={cn(
                    "h-7 rounded-lg border px-2.5 text-xs font-medium transition-colors",
                    hideCompleted
                      ? "border-primary/40 bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:bg-muted/40",
                  )}
                >
                  {hideCompleted ? "Showing open only" : "Hide completed"}
                </button>
              </div>
            </CardHeader>
            <CardContent>
              {filteredActions.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No recommendations match your current filters.
                </p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {filteredActions.map((action) => (
                    <PlaybookActionCard
                      key={action.id}
                      action={action}
                      completed={completedIds.has(action.id)}
                      expanded={expandedIds.has(action.id)}
                      onToggleComplete={() => toggleActionComplete(action.id)}
                      onToggleExpand={() => toggleActionExpanded(action.id)}
                    />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <KeywordOpportunitiesStudio
            keywords={aiSuggestions.keywordOpportunities}
            selectedKeyword={selectedKeyword}
            onSelectKeyword={handleSelectKeyword}
          />

          <PromptSuggestionsDeck
            prompts={aiSuggestions.suggestedPrompts}
            projectId={projectId}
            tracked={trackedPrompts}
            pendingIndex={pendingPromptIdx}
            isBulkTracking={isBulkTracking}
            onTrackOne={trackPrompt}
            onTrackAll={trackAllPrompts}
          />
        </>
      ) : hasLegacy ? (
        <Card>
          <CardContent className="grid gap-4 pt-6 md:grid-cols-2">
            {legacyRankingGuidance ? (
              <LegacyGuidanceSection icon={Search} title="Rank higher on Google" text={legacyRankingGuidance} />
            ) : null}
            {legacyAiVisibilityGuidance ? (
              <LegacyGuidanceSection icon={Bot} title="Get surfaced in AI answers" text={legacyAiVisibilityGuidance} />
            ) : null}
          </CardContent>
        </Card>
      ) : aiUnavailableReason === "failed" ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center text-muted-foreground">
            <AlertTriangle className="size-6 text-warning" />
            <p className="max-w-md text-sm">
              AI guidance generation failed for this report (OpenRouter is configured - the call itself didn&apos;t
              succeed after retrying). This can be transient - re-run the analysis to try again.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center text-muted-foreground">
            <Bot className="size-6" />
            <p className="max-w-md text-sm">
              Configure OpenRouter (<code>OPENROUTER_API_KEY</code>) to get AI-generated ranking guidance, AI-visibility
              guidance, real keyword opportunities, and AI Overview / LLM prompt suggestions for this page.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
