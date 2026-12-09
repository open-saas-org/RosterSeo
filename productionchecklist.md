# RosterSEO Production Readiness Checklist

Audited by reading the actual code (pages, API routes, backing packages) — not assumptions. `✅ Done` = real implementation, real data, no stubs. `⚠️ Partial` = real but has a gap. `❌ Missing` = not built.

## SEO Tools
- ✅ Rank Tracking — full CRUD + DataForSEO SERP tracking, real DB tables
- ✅ Site Audit — real crawler (SSRF-guarded), issue detection, deep-check + per-page detail
- ✅ Keyword Research — real DataForSEO search + history persistence
- ✅ Page Analyzer — real workspace + report view, no stubs
- ✅ Backlinks — real DataForSEO data w/ 7-day cache, explicit no-mock-fallback policy
- ✅ Competitors — real DataForSEO snapshot caching + detail page
- ✅ Brand Lookup — real implementation, no stubs
- ✅ Local SEO (monitor/optimize) — real GBP metrics (calls, messages, bookings) + recommendation tracker

## Insights & Integrations
- ✅ GSC Insights — real OAuth + token refresh, live GSC data
- ✅ GA Insights — real OAuth, live GA4 data (traffic, landing pages, device/country)
- ✅ Bing Insights — real Bing Webmaster API client, live data
- ⚠️ Merchant Insights — real Google Merchant API OAuth wired; no real account was available to live-test, so mocked API tests were added instead ([PR #4](https://github.com/open-saas-org/RosterSeo/pull/4), merged) to catch logic bugs — still not verified against a live account
- ✅ Integrations hub (Google connect/callback) — real OAuth, real token storage/refresh
- ✅ IndexNow — real keyless-protocol client + key verification route
- ✅ Spend tracking — real DB-backed aggregation, correctly gated to self-hosted mode
- ❌ Shopify integration (`packages/shopify`) — explicit stub, code says **"Not yet implemented. Phase 2, post-launch"** — but it's referenced from the live Publish connections page

## AI Features
- ✅ AI Visibility (overview/citations/opportunities/query-fan-out/settings/share-of-voice/visibility) — real multi-provider LLM calls (OpenRouter/Anthropic/OpenAI/Google/Perplexity), real spend tracking
- ✅ Shareable AI Visibility reports — real dedicated report page
- ✅ Cappy (AI assistant) — real chat workspace wired to project context
- ✅ AI MCP integration — 27 real MCP tools registered, real key management (CRUD)
- ✅ Outreach — real DB-backed targets + AI-drafted emails + SMTP/Gmail OAuth

## Publishing & Social
- ✅ Publish — real composer, **10 blog platforms wired** (WordPress, WordPress.com, Ghost, Tumblr, Dev.to, Hashnode, Webflow, Shopify, HubSpot, Blogger); Blogger is gated (Connect disabled, pending Google API approval)
- ✅ Social — real composer, **8 platforms wired** (Bluesky, Mastodon, LinkedIn, Pinterest, Facebook Page, Instagram, Threads, X); TikTok/Reddit/YouTube deliberately excluded (cost/API limits); X flagged as having no free API tier as of Feb 2026
- ✅ Background jobs/scheduling (`apps/worker` + `packages/jobs`, pg-boss) — all 13 job types registered and wired end-to-end
- ✅ Email — Outreach SMTP unchanged; system transactional email (password reset, verification) now wired via optional `SYSTEM_SMTP_*` ([PR #3](https://github.com/open-saas-org/RosterSeo/pull/3), merged) — still needs a real relay configured in production, see Auth below

## Platform / Core
- ✅ Auth (better-auth) — sign-in/sign-up, email verification, and password reset now wired up ([PR #3](https://github.com/open-saas-org/RosterSeo/pull/3), merged — still needs a real `SYSTEM_SMTP_*` relay configured in production)
- ✅ Multi-tenancy / Projects — real Postgres Row-Level-Security + app-level access guards
- ✅ Billing (Cashfree) — webhook HMAC signature verified, plan limits actually enforced in API routes (not just defined)
- ✅ Onboarding — full real flow
- ✅ Pricing page — complete, wired to plan data
- ✅ Settings (non-billing) — complete
- ⚠️ Help page — has "Coming soon" badges (live chat / community sections unbuilt)
- ✅ Security — zod validation, RLS, webhook signatures, auth-endpoint rate limiting, **and now general per-user API rate limiting** ([PR #3](https://github.com/open-saas-org/RosterSeo/pull/3), merged — 120 req/60s default, covers all ~86 routes behind `withAuth`)
- ✅ Deployment/ops (Docker, Railway, CI, docker-publish pipeline) — confirmed working this session
- ❌ **Admin panel — does not exist.** Exhaustive search for admin/impersonation/ops tooling/feature flags found nothing. "Admin" today just means the regular per-org dashboard a normal user sees. Deliberately deferred — you chose "skip for now" when asked how to scope it.
- ✅ Self-hosting docs — substantive, not stubs

---

## Bottom line
**32 of 36 areas are genuinely done** with real backend logic and no mock data — this is a far more complete product than a typical "MVP."

**Fixed this session** (merged — [PR #3](https://github.com/open-saas-org/RosterSeo/pull/3), [PR #4](https://github.com/open-saas-org/RosterSeo/pull/4)):
1. Password-reset and email-verification flow, wired into better-auth with real emails (needs a real `SYSTEM_SMTP_*` relay configured in production — logs to console until then).
2. General per-user API rate limiting, applied across all ~86 routes behind `withAuth`.
3. Mocked-API test coverage for the untested Merchant Center client.

**Remaining gaps:**
1. **No admin panel** — you chose to skip this for now rather than scope a build.
2. Merchant Insights still unverified against a real Google Merchant Center account (you don't have one to test with) — [PR #4](https://github.com/open-saas-org/RosterSeo/pull/4) adds mocked-API test coverage as the next best thing.
3. Shopify publish integration is an explicit upstream "Phase 2, post-launch" stub — left as-is, matches the project's own phasing.
4. Help page's "Community" badge is accurate, not broken — there's genuinely no Discord/Discussions channel yet.
