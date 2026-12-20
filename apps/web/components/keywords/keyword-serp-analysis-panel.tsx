"use client";

import { useState } from "react";
import { ExternalLink, Globe, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ListSkeleton } from "@/components/ui/loading-skeletons";
import type { SerpResult } from "@rosterseo/dataforseo";

// Real top-10 organic SERP for whichever keyword is currently selected in
// the results table - loaded strictly on button click (never auto-fetched
// when clicking a keyword row or opening the page) to avoid unexpected
// DataForSEO API charges.
export function KeywordSerpAnalysisPanel({
  projectId,
  keyword,
  locationCode,
}: {
  projectId: string;
  keyword: string;
  locationCode: number;
}) {
  const cacheKey = `${locationCode}:${keyword.toLowerCase()}`;
  const [resultsByKey, setResultsByKey] = useState<Record<string, SerpResult[]>>({});
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [errorByKey, setErrorByKey] = useState<Record<string, string>>({});

  const results = cacheKey in resultsByKey ? resultsByKey[cacheKey] : null;
  const isLoading = loadingKey === cacheKey;
  const error = errorByKey[cacheKey] ?? null;

  async function loadSerp() {
    setLoadingKey(cacheKey);
    setErrorByKey((prev) => {
      const next = { ...prev };
      delete next[cacheKey];
      return next;
    });
    try {
      const res = await fetch(
        `/api/projects/${projectId}/keyword-research/serp?keyword=${encodeURIComponent(keyword)}&locationCode=${locationCode}`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error ?? "Couldn't load SERP results.");
      setResultsByKey((prev) => ({ ...prev, [cacheKey]: data.results ?? [] }));
    } catch (err) {
      setErrorByKey((prev) => ({
        ...prev,
        [cacheKey]: err instanceof Error ? err.message : "Couldn't load SERP results.",
      }));
    } finally {
      setLoadingKey((current) => (current === cacheKey ? null : current));
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <Globe className="size-4 text-seo" /> SERP Analysis
          </CardTitle>
          <CardDescription>{keyword}</CardDescription>
        </div>
        {results !== null ? (
          <Button variant="outline" size="xs" onClick={loadSerp} disabled={isLoading}>
            {isLoading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            Refresh SERP
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <ListSkeleton rows={4} />
        ) : error ? (
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm text-destructive">{error}</p>
            <Button variant="outline" size="sm" onClick={loadSerp}>
              Retry live SERP
            </Button>
          </div>
        ) : results === null ? (
          <div className="flex flex-col items-start gap-3 rounded-lg border bg-muted/20 p-4">
            <p className="text-sm text-muted-foreground">
              Click below to fetch the live top-10 Google SERP from DataForSEO for this keyword.
            </p>
            <Button size="sm" onClick={loadSerp}>
              <Globe className="size-3.5" />
              Load live SERP
            </Button>
          </div>
        ) : results.length === 0 ? (
          <p className="text-sm text-muted-foreground">No organic results found for this keyword.</p>
        ) : (
          <>
            <p className="mb-3 text-sm text-muted-foreground">{results.length} organic results</p>
            <ol className="flex flex-col divide-y">
              {results.map((result) => (
                <li key={`${result.position}-${result.url}`} className="flex items-start gap-3 py-2.5">
                  <span className="mt-0.5 w-5 shrink-0 text-sm tabular-nums text-muted-foreground">
                    {result.position}
                  </span>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <a
                      href={result.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-1 text-sm font-medium text-foreground hover:text-primary hover:underline"
                    >
                      <span className="truncate">{result.title || result.domain}</span>
                      <ExternalLink className="size-3 shrink-0 text-muted-foreground" />
                    </a>
                    <span className="truncate text-xs text-muted-foreground">{result.domain}</span>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </CardContent>
    </Card>
  );
}
