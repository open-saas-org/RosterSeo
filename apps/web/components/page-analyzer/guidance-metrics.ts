import type { KeywordMetrics } from "@rosterseo/dataforseo";
import type { PageAnalysisAiSuggestions } from "@/components/page-analyzer/analysis";

export type PlaybookTrack = "seo" | "ai";
export type PlaybookPriority = "high" | "medium" | "low";

export interface PlaybookAction {
  id: string;
  track: PlaybookTrack;
  title: string;
  why: string;
  priority: PlaybookPriority;
}

export interface PlaybookPrioritySummary {
  total: number;
  high: number;
  medium: number;
  low: number;
  seoCount: number;
  aiCount: number;
}

const PRIORITY_ORDER: Record<PlaybookPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

export function buildPlaybookActions(ai: PageAnalysisAiSuggestions): PlaybookAction[] {
  const seoActions: PlaybookAction[] = ai.rankingRecommendations.map((rec, index) => ({
    id: `seo-${index}`,
    track: "seo",
    title: rec.title,
    why: rec.why,
    priority: rec.priority,
  }));

  const aiActions: PlaybookAction[] = ai.aiVisibilityRecommendations.map((rec, index) => ({
    id: `ai-${index}`,
    track: "ai",
    title: rec.title,
    why: rec.why,
    priority: rec.priority,
  }));

  return [...seoActions, ...aiActions].sort((a, b) => {
    const pDiff = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
    if (pDiff !== 0) return pDiff;
    return a.id.localeCompare(b.id);
  });
}

export function summarizePlaybookPriorities(actions: PlaybookAction[]): PlaybookPrioritySummary {
  let high = 0;
  let medium = 0;
  let low = 0;
  let seoCount = 0;
  let aiCount = 0;

  for (const action of actions) {
    if (action.priority === "high") high += 1;
    else if (action.priority === "medium") medium += 1;
    else low += 1;

    if (action.track === "seo") seoCount += 1;
    else aiCount += 1;
  }

  return {
    total: actions.length,
    high,
    medium,
    low,
    seoCount,
    aiCount,
  };
}

export function scoreKeywordOpportunity(k: KeywordMetrics): number {
  return (k.searchVolume * Math.max(0, 100 - k.difficulty)) / 100;
}

export function isQuickWinKeyword(k: KeywordMetrics): boolean {
  return k.searchVolume > 0 && k.difficulty <= 40;
}

export function computeTrendDeltaPercent(trend: number[]): number | null {
  if (!Array.isArray(trend) || trend.length < 6) return null;
  const recent = trend.slice(-3);
  const prior = trend.slice(-6, -3);
  const recentAvg = recent.reduce((sum, n) => sum + n, 0) / recent.length;
  const priorAvg = prior.reduce((sum, n) => sum + n, 0) / prior.length;
  if (priorAvg <= 0) return null;
  return Math.round(((recentAvg - priorAvg) / priorAvg) * 100);
}

export function formatPlaybookMarkdown(actions: PlaybookAction[], completedIds: Set<string>): string {
  const sections: Array<{ track: PlaybookTrack; heading: string }> = [
    { track: "seo", heading: "## Rank higher on Google" },
    { track: "ai", heading: "## Get surfaced in AI answers" },
  ];

  const blocks: string[] = [];
  for (const section of sections) {
    const items = actions.filter((a) => a.track === section.track);
    if (items.length === 0) continue;
    const lines = items.map((item) => {
      const check = completedIds.has(item.id) ? "x" : " ";
      const priorityLabel = item.priority.toUpperCase();
      return `- [${check}] **[${priorityLabel}]** ${item.title}\n  ${item.why}`;
    });
    blocks.push(`${section.heading}\n\n${lines.join("\n")}`);
  }

  return blocks.join("\n\n");
}
