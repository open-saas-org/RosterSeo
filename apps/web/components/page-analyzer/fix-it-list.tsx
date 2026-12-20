"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Cpu,
  FileText,
  Info,
  LayoutGrid,
  PartyPopper,
  ShieldAlert,
  type LucideIcon,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "@/components/ui/accordion";
import { ImpactBadge, type Impact } from "@/components/impact-badge";
import { cn } from "@/lib/utils";
import type { Finding, FindingCategory, FindingImpact } from "@/components/page-analyzer/analysis";

const CATEGORY_ICONS: Record<FindingCategory, LucideIcon> = {
  Technical: Cpu,
  Content: FileText,
  Structure: LayoutGrid,
  Indexability: ShieldAlert,
};

const CATEGORIES: Array<"All" | FindingCategory> = ["All", "Technical", "Content", "Structure", "Indexability"];

function SeverityIcon({ impact }: { impact: FindingImpact }) {
  if (impact === "High") return <AlertCircle className="size-4 shrink-0 text-destructive" />;
  if (impact === "Medium") return <AlertTriangle className="size-4 shrink-0 text-warning" />;
  return <Info className="size-4 shrink-0 text-info" />;
}

function ImpactMeter({ impact }: { impact: FindingImpact }) {
  const filled = impact === "High" ? 3 : impact === "Medium" ? 2 : 1;
  const activeClass =
    impact === "High" ? "bg-destructive" : impact === "Medium" ? "bg-warning" : "bg-info";
  return (
    <div className="hidden items-center gap-0.5 sm:flex" title={`${impact} impact`}>
      {[1, 2, 3].map((slot) => (
        <span
          key={slot}
          className={cn("h-2.5 w-1.5 rounded-[1px]", slot <= filled ? activeClass : "bg-muted")}
        />
      ))}
    </div>
  );
}

export function FixItList({
  findings,
  impactFilter = "All",
  onImpactFilterChange,
}: {
  findings: Finding[];
  impactFilter?: "All" | FindingImpact;
  onImpactFilterChange?: (impact: "All" | FindingImpact) => void;
}) {
  const [categoryFilter, setCategoryFilter] = useState<"All" | FindingCategory>("All");

  const categoryCounts = useMemo(() => {
    const map = new Map<FindingCategory, number>();
    for (const f of findings) {
      map.set(f.category, (map.get(f.category) ?? 0) + 1);
    }
    return map;
  }, [findings]);

  const filtered = useMemo(
    () =>
      findings.filter((f) => {
        if (impactFilter !== "All" && f.impact !== impactFilter) return false;
        if (categoryFilter !== "All" && f.category !== categoryFilter) return false;
        return true;
      }),
    [findings, impactFilter, categoryFilter],
  );

  return (
    <Card id="fix-it-plan">
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <span>Top issues & fix-it plan</span>
              <Badge variant="secondary" className="tabular-nums">
                {filtered.length}
                {filtered.length !== findings.length ? ` of ${findings.length}` : ""}
              </Badge>
            </CardTitle>
            <CardDescription>
              Prioritized by expected ranking impact, generated from real crawl and competitor findings.
            </CardDescription>
          </div>
          {impactFilter !== "All" && onImpactFilterChange ? (
            <button
              type="button"
              onClick={() => onImpactFilterChange("All")}
              className="text-xs font-medium text-primary hover:underline"
            >
              Showing {impactFilter} impact — reset
            </button>
          ) : null}
        </div>

        {findings.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORIES.map((cat) => {
              const count = cat === "All" ? findings.length : categoryCounts.get(cat) ?? 0;
              if (cat !== "All" && count === 0) return null;
              const active = categoryFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span>{cat}</span>
                  <span className={cn("tabular-nums", active ? "opacity-80" : "text-muted-foreground")}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}
      </CardHeader>
      <CardContent>
        {findings.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center text-muted-foreground">
            <PartyPopper className="size-6 text-success" />
            <p className="text-sm">No issues found by the rule-based checks. Nice work.</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center text-muted-foreground">
            <p className="text-sm">No issues match the selected filters.</p>
            <button
              type="button"
              onClick={() => {
                setCategoryFilter("All");
                onImpactFilterChange?.("All");
              }}
              className="text-xs font-medium text-primary hover:underline"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <Accordion multiple defaultValue={filtered[0] ? [filtered[0].id] : []}>
            {filtered.map((finding) => {
              const CategoryIcon = CATEGORY_ICONS[finding.category];
              return (
                <AccordionItem key={finding.id} value={finding.id}>
                  <AccordionTrigger className="hover:no-underline">
                    <span className="flex flex-1 flex-wrap items-center gap-2.5 pr-4">
                      <SeverityIcon impact={finding.impact} />
                      <span className="font-medium text-foreground">{finding.title}</span>
                      <span className="ml-auto flex items-center gap-2">
                        <ImpactMeter impact={finding.impact} />
                        <ImpactBadge impact={finding.impact as Impact} />
                        <Badge variant="outline" className="gap-1 font-normal">
                          <CategoryIcon className="size-3" />
                          {finding.category}
                        </Badge>
                      </span>
                    </span>
                  </AccordionTrigger>
                  <AccordionContent>
                    <p className="pl-6 text-sm leading-relaxed text-muted-foreground">{finding.description}</p>
                  </AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>
        )}
      </CardContent>
    </Card>
  );
}
