# Crawl Status — feature idea → built

Status: **implemented and on `main`** (commit `cf1d2c1`, 2026-12-20).
Reviewed 2026-12-22 against the design below — no blocking bugs found.
The rest of this file is the original brainstorm, kept for reference.

## Review verdict (2026-12-22)

Solid implementation, follows the hybrid design recommended below:

- `crawl_status_urls` (cache) + `crawl_status_runs` (sweep progress) —
  `packages/db/src/app-schema.ts:510-564`. Page reads the cache; nothing
  calls GSC live on page load.
- Background sweep (`apps/worker/src/features/crawl-status-runner.ts`):
  concurrency 2, 350ms pacing, catches `GscQuotaExceededError` and pauses
  (`quota_paused`) instead of hammering the API. Cancellable mid-sweep.
- Per-row "Recheck" (`.../crawl-status/inspect/route.ts`) does the
  on-demand live GSC call, as designed.
- IndexNow route is correctly labeled — UI explicitly says it notifies
  Bing/Yandex/Seznam/Naver and "not Google" (`crawl-status-workspace.tsx`).
  For Google, "index it" deep-links to GSC's own inspect tool where the
  user clicks "Request Indexing" themselves — safer than the unofficial
  Indexing API I'd floated.
- Every API route checks `requireProjectAccess` + GSC connection/property
  gating, consistent with sibling routes.
- Sitemap parsing reuses `discoverSitemapUrls` (`packages/crawler/src/sitemap.ts`),
  the same function Site Audit wraps — not duplicated — and SSRF
  protection (`ssrf-guard.ts`) applies automatically through it.
- `tsc --noEmit` clean across `web`/`crawler`/`jobs`/`worker`; existing
  tests pass (`crawler` 18/18, `diagnostics.test.ts` 10/10).

**Only real gap:** no tests for `load-crawl-status.ts`, `gsc-connection.ts`,
the API routes, or `crawl-status-runner.ts` itself — only the pure-function
diagnostics logic is tested. Matches this repo's existing "test coverage
is a start, not a finish line" pattern, not a regression. Not blocking.

---

## Original brainstorm (idea stage, pre-implementation)

## The idea (user's own words)

A tab under SEO that:
- Links to the project's sitemap and lists every URL in it.
- For each URL, shows crawl/index stats — last crawled date, indexed or
  not, and if not (or if there's an issue), what the issue is.
- If a URL isn't indexed or has an issue, a button right there to submit
  it for (re)indexing.
- Connects to the project's linked Google Search Console account for the
  crawl/index status data.

Simple framing: "list all URLs in the sitemap, show the stats — last
crawled etc. If it's crawled fine, show last crawled. If not, a button to
index it from here itself."

## Why this might be worth building

Every SEO tool shows rankings and traffic; very few give a flat, sitemap-
driven checklist of "here's every URL you said matters, here's whether
Google actually has it, go fix the ones that don't" in one list with a
one-click fix action. It's a genuinely different angle from what GSC's
own UI does (GSC buries this per-URL, one at a time, in its URL
Inspection tool — there's no bulk "all my sitemap URLs at a glance" view
there).

## What already exists in this codebase (confirmed 2026-12-20)

- **Site Audit's sitemap parsing is reusable** —
  `apps/worker/src/features/audit-runner.ts` already parses
  `sitemap.xml`, including sitemap *indexes* (a sitemap that points to
  other sitemaps), to seed its own crawl. This feature should reuse that
  parsing logic rather than write a second sitemap parser.
- **GSC Insights** (`apps/web/app/(dashboard)/gsc-insights`) only wraps
  Search Analytics (clicks/queries/impressions, aggregate performance).
  It never calls Google's per-URL status APIs — confirmed nothing in the
  repo calls `urlInspection.index.inspect` or `sitemaps.list` anywhere.
- **IndexNow** (the "Notify search engines" button already live in Site
  Audit) only reaches Bing, Yandex, Seznam, and Naver. **Google does not
  participate in IndexNow at all** — that existing button cannot become
  the "index it" action for this feature. Google needs either the URL
  Inspection API's resubmission trigger, or Google's separate Indexing
  API (officially sanctioned only for JobPosting/BroadcastEvent pages —
  using it for arbitrary URLs works for many people in practice but
  isn't officially supported; flag this to the end user either way).

**Conclusion: nothing like this exists yet. It would be genuinely new.**

## The one hard technical constraint

Google's Search Console API has **no bulk "list every URL + its index
status" endpoint**. Per-URL index status only comes from the URL
Inspection API (`urlInspection.index.inspect`), which is:
- One URL per call.
- Quota-limited (order of a few hundred to ~2,000 requests/property/day
  depending on verification level) and not fast (each call can take a
  couple of seconds).

So for a sitemap with hundreds/thousands of URLs, this **cannot** be a
live "load the page, call GSC for every URL" flow. It needs:
1. A background job (this codebase already has `apps/worker` +
   `packages/jobs` on pg-boss) that walks the sitemap's URL list slowly,
   respecting quota, and writes results to a DB table.
2. The dashboard page reads cached results from that table (with a
   visible "last checked" timestamp per URL), not live API calls.
3. A sensible refresh cadence (e.g. re-check each URL every N days, or
   on-demand "recheck this one" for a single URL, which *can* be a live
   call since it's one URL at a time).

## Three ways to handle the quota constraint

1. **Background sweep** — a worker job (reuse the pg-boss infra Site
   Audit already uses) walks the sitemap list slowly, caching each URL's
   status in a new table on a schedule/budget. The page just reads the
   cache. Scales to any sitemap size, but status can be hours/days stale.
2. **On-demand, scoped** — user picks a handful of URLs to check "live"
   right now; no caching table needed. Simple, but doesn't give the
   "list all URLs" view the user wants.
3. **Hybrid (recommended)** — sitemap list renders from the cheap cached
   table (kept warm by the sweep), with a per-row "re-check now" button
   that spends one live quota call. Gives the full list view immediately
   and still lets the user force a fresh check on anything stale, without
   burning quota on URLs nobody's looking at.

## Rough shape of a build (not a commitment, just a starting sketch)

- Parse the project's `sitemap.xml` (reuse/extend whatever Site Audit
  already uses for sitemap discovery, if it does).
- New DB table: one row per (project, URL) — `lastCheckedAt`,
  `indexStatus` (indexed / not indexed / error), `issue` (text, from
  GSC's inspection result), `lastCrawledAt` (from GSC's own data, if it
  returns one).
- A new worker job type that walks the list, rate-limited, calling the
  URL Inspection API per URL, updating the table.
- A page/tab listing all URLs with status + a per-row "Request indexing"
  button (single live call, since it's one URL).
- Gate the whole feature behind an active GSC connection (same pattern
  GSC Insights already uses).

## Open questions for when this gets picked up

- Does Site Audit's crawler already parse sitemap.xml? If yes, reuse
  that instead of writing a second sitemap parser.
- What should the "request indexing" button actually call — URL
  Inspection's implicit resubmission, or the (unofficial-for-this-use)
  Indexing API? Needs a decision + a clear caveat to the end user either
  way.
- Refresh cadence and how much of GSC's daily quota this feature is
  allowed to spend automatically vs. reserved for on-demand user clicks.
- UX for sitemaps with thousands of URLs — pagination/filtering, and how
  "not yet checked" is shown while the background job is still working
  through a large sitemap for the first time.
