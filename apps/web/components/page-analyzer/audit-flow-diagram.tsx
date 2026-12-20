"use client";

import { ArrowRight, CheckCircle2, AlertTriangle, XCircle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { PageAnalyzerResult } from "@/components/page-analyzer/analysis";
import { computeAuditFlowStages, type AuditFlowStage } from "@/components/page-analyzer/page-analyzer-metrics";

function StageStatusIcon({ status }: { status: AuditFlowStage["status"] }) {
  if (status === "pass") return <CheckCircle2 className="size-4 shrink-0 text-success" />;
  if (status === "warning") return <AlertTriangle className="size-4 shrink-0 text-warning" />;
  return <XCircle className="size-4 shrink-0 text-destructive" />;
}

export function AuditFlowDiagram({
  report,
  onSelectStage,
}: {
  report: PageAnalyzerResult;
  onSelectStage: (targetTab: AuditFlowStage["targetTab"], stageId: AuditFlowStage["id"]) => void;
}) {
  const stages = computeAuditFlowStages(report);

  return (
    <Card size="sm">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold">SEO Audit Flow</CardTitle>
        <CardDescription className="text-xs">
          Follow how this page moves from crawling to ranking. Click any stage to inspect its details.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-2 lg:flex-row lg:items-stretch lg:gap-1.5">
          {stages.map((stage, index) => (
            <div key={stage.id} className="flex flex-1 items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => onSelectStage(stage.targetTab, stage.id)}
                className={cn(
                  "group flex h-full w-full flex-col justify-between gap-2 rounded-lg border p-3 text-left transition-all hover:shadow-sm",
                  stage.status === "pass" && "border-t-2 border-t-success bg-success/[0.03] hover:bg-success/[0.06]",
                  stage.status === "warning" && "border-t-2 border-t-warning bg-warning/[0.04] hover:bg-warning/[0.08]",
                  stage.status === "error" &&
                    "border-t-2 border-t-destructive bg-destructive/[0.04] hover:bg-destructive/[0.08]",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground">
                      {stage.step}
                    </span>
                    <span className="truncate text-xs font-medium text-muted-foreground group-hover:text-foreground">
                      {stage.title}
                    </span>
                  </div>
                  <StageStatusIcon status={stage.status} />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold tabular-nums text-foreground">{stage.metric}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{stage.detail}</p>
                </div>
              </button>
              {index < stages.length - 1 ? (
                <ArrowRight className="hidden size-3.5 shrink-0 text-muted-foreground/50 lg:block" aria-hidden="true" />
              ) : null}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
