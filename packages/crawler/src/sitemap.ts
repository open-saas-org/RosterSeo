import { load } from "cheerio";
import { assertPublicHost } from "./ssrf-guard";

export interface SitemapUrlEntry {
  url: string;
  lastmod: string | null;
  sourceSitemap: string;
}

export interface DiscoverSitemapOptions {
  domain: string;
  customSitemapUrl?: string;
  candidateSitemapUrls?: string[];
  maxUrls?: number;
  maxChildSitemaps?: number;
  timeoutMs?: number;
}

export interface DiscoverSitemapResult {
  sitemapUrl: string | null;
  childSitemaps: string[];
  entries: SitemapUrlEntry[];
  truncated: boolean;
  errors: string[];
}

export interface ParsedSitemapXml {
  kind: "index" | "urlset" | "unknown";
  childSitemaps: string[];
  entries: SitemapUrlEntry[];
}

const DEFAULT_MAX_URLS = 2000;
const DEFAULT_MAX_CHILD_SITEMAPS = 25;
const DEFAULT_TIMEOUT_MS = 8000;
const MAX_INDEX_DEPTH = 2;

function normalizeDomain(domain: string): string {
  return domain
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .replace(/\.+$/, "")
    .toLowerCase();
}

function stripWww(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

function matchesProjectDomain(urlString: string, cleanDomain: string): boolean {
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    return stripWww(parsed.hostname) === stripWww(cleanDomain);
  } catch {
    return false;
  }
}

function isXmlUrl(urlString: string): boolean {
  try {
    return new URL(urlString).pathname.toLowerCase().endsWith(".xml");
  } catch {
    return urlString.toLowerCase().endsWith(".xml");
  }
}

function normalizeText(value: string): string {
  return value.trim();
}

/**
 * Pure parser for sitemap XML documents (`<urlset>` or `<sitemapindex>`).
 * Uses cheerio XML mode so CDATA sections, namespaces, and XML entities
 * are decoded reliably.
 */
export function parseSitemapXml(xml: string, sourceSitemap: string): ParsedSitemapXml {
  if (!xml || !xml.trim()) {
    return { kind: "unknown", childSitemaps: [], entries: [] };
  }

  const $ = load(xml, { xmlMode: true });
  const hasIndex = $("sitemapindex").length > 0;
  const hasUrlset = $("urlset").length > 0;

  if (hasIndex) {
    const childSitemaps: string[] = [];
    $("sitemapindex > sitemap > loc, sitemap > loc").each((_, el) => {
      const loc = normalizeText($(el).text());
      if (loc) childSitemaps.push(loc);
    });
    return {
      kind: "index",
      childSitemaps: [...new Set(childSitemaps)],
      entries: [],
    };
  }

  if (hasUrlset) {
    const entries: SitemapUrlEntry[] = [];
    $("urlset > url, url").each((_, el) => {
      const loc = normalizeText($(el).find("loc").first().text());
      if (!loc) return;
      const lastmodRaw = normalizeText($(el).find("lastmod").first().text());
      entries.push({
        url: loc,
        lastmod: lastmodRaw || null,
        sourceSitemap,
      });
    });
    return {
      kind: "urlset",
      childSitemaps: [],
      entries,
    };
  }

  return { kind: "unknown", childSitemaps: [], entries: [] };
}

async function fetchTextSafe(url: string, timeoutMs: number): Promise<{ text: string | null; error: string | null }> {
  try {
    await assertPublicHost(url);
    const res = await fetch(url, {
      headers: { "User-Agent": "SEOToolBot/1.0" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return { text: null, error: `${url} returned HTTP ${res.status}` };
    }
    return { text: await res.text(), error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { text: null, error: `Failed to fetch ${url}: ${message}` };
  }
}

function extractRobotsSitemaps(robotsTxt: string): string[] {
  const results: string[] = [];
  for (const line of robotsTxt.split(/\r?\n/)) {
    const match = line.match(/^\s*Sitemap:\s*(https?:\/\/\S+)/i);
    if (match?.[1]) {
      results.push(match[1].trim());
    }
  }
  return [...new Set(results)];
}

/**
 * Discovers and parses a project's sitemap(s), expanding `<sitemapindex>`
 * files up to depth 2 while enforcing SSRF checks, host filtering,
 * deduplication, and explicit caps.
 */
export async function discoverSitemapUrls(options: DiscoverSitemapOptions): Promise<DiscoverSitemapResult> {
  const cleanDomain = normalizeDomain(options.domain);
  const maxUrls = Math.max(1, options.maxUrls ?? DEFAULT_MAX_URLS);
  const maxChildSitemaps = Math.max(1, options.maxChildSitemaps ?? DEFAULT_MAX_CHILD_SITEMAPS);
  const timeoutMs = Math.max(500, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  const errors: string[] = [];
  const childSitemaps: string[] = [];
  const childSitemapSet = new Set<string>();
  const visitedSitemaps = new Set<string>();
  const entryMap = new Map<string, SitemapUrlEntry>();
  let truncated = false;
  let resolvedSitemapUrl: string | null = null;

  async function processSitemap(url: string, depth: number): Promise<boolean> {
    if (visitedSitemaps.has(url)) return false;
    visitedSitemaps.add(url);

    const { text, error } = await fetchTextSafe(url, timeoutMs);
    if (text === null) {
      if (error) errors.push(error);
      return false;
    }

    const parsed = parseSitemapXml(text, url);
    if (parsed.kind === "unknown") {
      errors.push(`${url} did not contain a valid <urlset> or <sitemapindex>`);
      return false;
    }

    if (!resolvedSitemapUrl) {
      resolvedSitemapUrl = url;
    }

    if (parsed.kind === "index") {
      if (depth >= MAX_INDEX_DEPTH) {
        return true;
      }
      for (const childUrl of parsed.childSitemaps) {
        if (childSitemapSet.size >= maxChildSitemaps) {
          truncated = true;
          break;
        }
        if (!matchesProjectDomain(childUrl, cleanDomain)) {
          continue;
        }
        if (!childSitemapSet.has(childUrl)) {
          childSitemapSet.add(childUrl);
          childSitemaps.push(childUrl);
        }
        if (entryMap.size >= maxUrls) {
          truncated = true;
          break;
        }
        await processSitemap(childUrl, depth + 1);
      }
      return true;
    }

    for (const entry of parsed.entries) {
      if (!matchesProjectDomain(entry.url, cleanDomain) || isXmlUrl(entry.url)) {
        continue;
      }
      if (entryMap.has(entry.url)) {
        const existing = entryMap.get(entry.url)!;
        if (!existing.lastmod && entry.lastmod) {
          existing.lastmod = entry.lastmod;
        }
        continue;
      }
      if (entryMap.size >= maxUrls) {
        truncated = true;
        break;
      }
      entryMap.set(entry.url, entry);
    }

    return true;
  }

  const customUrl = options.customSitemapUrl?.trim();
  if (customUrl) {
    await processSitemap(customUrl, 0);
    return {
      sitemapUrl: resolvedSitemapUrl,
      childSitemaps,
      entries: [...entryMap.values()],
      truncated,
      errors,
    };
  }

  const candidates = (options.candidateSitemapUrls ?? [])
    .map((u) => u.trim())
    .filter((u) => u.length > 0 && matchesProjectDomain(u, cleanDomain));

  if (candidates.length > 0) {
    for (const candidate of [...new Set(candidates)]) {
      if (childSitemapSet.size >= maxChildSitemaps || entryMap.size >= maxUrls) {
        if (entryMap.size >= maxUrls) truncated = true;
        break;
      }
      await processSitemap(candidate, 0);
    }
    if (resolvedSitemapUrl) {
      return {
        sitemapUrl: resolvedSitemapUrl,
        childSitemaps,
        entries: [...entryMap.values()],
        truncated,
        errors,
      };
    }
  }

  const defaultSitemap = `https://${cleanDomain}/sitemap.xml`;
  await processSitemap(defaultSitemap, 0);
  if (resolvedSitemapUrl) {
    return {
      sitemapUrl: resolvedSitemapUrl,
      childSitemaps,
      entries: [...entryMap.values()],
      truncated,
      errors,
    };
  }

  const robotsUrl = `https://${cleanDomain}/robots.txt`;
  const robots = await fetchTextSafe(robotsUrl, timeoutMs);
  if (robots.text) {
    const robotsSitemaps = extractRobotsSitemaps(robots.text).filter((u) => matchesProjectDomain(u, cleanDomain));
    for (const sitemapFromRobots of robotsSitemaps) {
      if (entryMap.size >= maxUrls) {
        truncated = true;
        break;
      }
      await processSitemap(sitemapFromRobots, 0);
      if (resolvedSitemapUrl && entryMap.size > 0) break;
    }
  } else if (robots.error) {
    errors.push(robots.error);
  }

  return {
    sitemapUrl: resolvedSitemapUrl,
    childSitemaps,
    entries: [...entryMap.values()],
    truncated,
    errors,
  };
}

/**
 * Convenience wrapper used by Site Audit to seed its BFS frontier from a
 * site's sitemap without duplicating sitemap fetch/index-expansion logic.
 */
export async function getSitemapSeedUrls(domain: string, max: number, customSitemapUrl?: string): Promise<string[]> {
  try {
    const result = await discoverSitemapUrls({
      domain,
      customSitemapUrl,
      maxUrls: max,
      maxChildSitemaps: 10,
      timeoutMs: 5000,
    });
    return result.entries.map((e) => e.url);
  } catch (err) {
    console.error(`Failed to fetch sitemap for ${domain}:`, err);
    return [];
  }
}
