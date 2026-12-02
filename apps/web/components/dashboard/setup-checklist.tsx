"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Circle, ChevronRight, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress, ProgressIndicator, ProgressTrack } from "@/components/ui/progress";

export type ChecklistItem = {
  id: string;
  title: string;
  description: string;
  href: string;
  done: boolean;
};

export function SetupChecklist({
  projectId,
  items,
}: {
  projectId: string;
  items: ChecklistItem[];
}) {
  const storageKey = `rosterseo:setup-checklist-dismissed:${projectId}`;
  const [dismissed, setDismissed] = useState<boolean | null>(null);

  useEffect(() => {
    try {
      setDismissed(window.localStorage.getItem(storageKey) === "1");
    } catch {
      setDismissed(false);
    }
  }, [storageKey]);

  if (dismissed === null || dismissed) {
    return null;
  }

  const completedCount = items.filter((item) => item.done).length;
  const pct = items.length > 0 ? Math.round((completedCount / items.length) * 100) : 0;

  function handleDismiss() {
    try {
      window.localStorage.setItem(storageKey, "1");
    } catch {
      // ignore storage errors
    }
    setDismissed(true);
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <CardTitle className="text-base">Recommended setup</CardTitle>
              <Badge variant="secondary">Optional</Badge>
              <span className="text-xs text-muted-foreground tabular-nums">
                {completedCount}/{items.length} completed
              </span>
            </div>
            <CardDescription>
              Connect your data sources and configure tracking to get the most out of RosterSEO. Dismiss anytime.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleDismiss}
            className="shrink-0 gap-1 text-muted-foreground hover:text-foreground"
            aria-label="Dismiss setup checklist"
          >
            <X className="size-4" />
            Dismiss
          </Button>
        </div>
        <Progress value={pct} className="pt-2">
          <ProgressTrack>
            <ProgressIndicator />
          </ProgressTrack>
        </Progress>
      </CardHeader>
      <CardContent>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <Link
              key={item.id}
              href={item.href}
              className="group flex items-start gap-3 rounded-lg border border-border/60 bg-muted/20 p-3 transition-colors hover:bg-muted/50"
            >
              {item.done ? (
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />
              ) : (
                <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground/60" />
              )}
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-medium ${item.done ? "text-muted-foreground line-through" : ""}`}>
                  {item.title}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">{item.description}</p>
              </div>
              <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
            </Link>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
