import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

vi.mock("./ssrf-guard", () => ({
  assertPublicHost: vi.fn().mockResolvedValue(undefined),
}));

import { assertPublicHost } from "./ssrf-guard";
import { discoverSitemapUrls, getSitemapSeedUrls, parseSitemapXml } from "./sitemap";

describe("parseSitemapXml", () => {
  it("parses urlset entries with and without lastmod", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url>
          <loc>https://example.com/a?x=1&amp;y=2</loc>
          <lastmod>2026-12-01T10:00:00Z</lastmod>
        </url>
        <url>
          <loc><![CDATA[  https://example.com/b  ]]></loc>
          <lastmod>   </lastmod>
        </url>
      </urlset>`;

    const result = parseSitemapXml(xml, "https://example.com/sitemap.xml");
    expect(result.kind).toBe("urlset");
    expect(result.childSitemaps).toEqual([]);
    expect(result.entries).toEqual([
      {
        url: "https://example.com/a?x=1&y=2",
        lastmod: "2026-12-01T10:00:00Z",
        sourceSitemap: "https://example.com/sitemap.xml",
      },
      {
        url: "https://example.com/b",
        lastmod: null,
        sourceSitemap: "https://example.com/sitemap.xml",
      },
    ]);
  });

  it("parses sitemapindex child locations", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <sitemap><loc>https://example.com/sitemap-pages.xml</loc></sitemap>
        <sitemap><loc>https://example.com/sitemap-blog.xml</loc></sitemap>
        <sitemap><loc>https://example.com/sitemap-pages.xml</loc></sitemap>
      </sitemapindex>`;

    const result = parseSitemapXml(xml, "https://example.com/sitemap.xml");
    expect(result.kind).toBe("index");
    expect(result.childSitemaps).toEqual([
      "https://example.com/sitemap-pages.xml",
      "https://example.com/sitemap-blog.xml",
    ]);
    expect(result.entries).toEqual([]);
  });

  it("returns unknown for empty or malformed non-sitemap XML", () => {
    expect(parseSitemapXml("", "https://example.com/sitemap.xml").kind).toBe("unknown");
    expect(parseSitemapXml("<html><body>Not a sitemap</body></html>", "https://example.com/sitemap.xml").kind).toBe("unknown");
  });
});

describe("discoverSitemapUrls", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("expands sitemap indexes, deduplicates URLs, filters foreign hosts and xml entries", async () => {
    const responses: Record<string, string> = {
      "https://example.com/sitemap.xml": `
        <sitemapindex>
          <sitemap><loc>https://example.com/pages.xml</loc></sitemap>
          <sitemap><loc>https://www.example.com/blog.xml</loc></sitemap>
          <sitemap><loc>https://evil.other/sitemap.xml</loc></sitemap>
        </sitemapindex>`,
      "https://example.com/pages.xml": `
        <urlset>
          <url><loc>https://example.com/</loc></url>
          <url><loc>https://example.com/pricing</loc><lastmod>2026-12-10</lastmod></url>
          <url><loc>https://example.com/nested.xml</loc></url>
          <url><loc>https://foreign.com/page</loc></url>
        </urlset>`,
      "https://www.example.com/blog.xml": `
        <urlset>
          <url><loc>https://example.com/pricing</loc><lastmod>2026-12-10</lastmod></url>
          <url><loc>https://www.example.com/blog/post-1</loc><lastmod>2026-12-12</lastmod></url>
        </urlset>`,
    };

    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url in responses) {
        return new Response(responses[url], { status: 200 });
      }
      return new Response("Not found", { status: 404 });
    }) as typeof fetch;

    const result = await discoverSitemapUrls({ domain: "example.com" });
    expect(result.sitemapUrl).toBe("https://example.com/sitemap.xml");
    expect(result.childSitemaps).toEqual([
      "https://example.com/pages.xml",
      "https://www.example.com/blog.xml",
    ]);
    expect(result.entries).toEqual([
      { url: "https://example.com/", lastmod: null, sourceSitemap: "https://example.com/pages.xml" },
      { url: "https://example.com/pricing", lastmod: "2026-12-10", sourceSitemap: "https://example.com/pages.xml" },
      { url: "https://www.example.com/blog/post-1", lastmod: "2026-12-12", sourceSitemap: "https://www.example.com/blog.xml" },
    ]);
    expect(result.truncated).toBe(false);
    expect(assertPublicHost).toHaveBeenCalledWith("https://example.com/sitemap.xml");
    expect(assertPublicHost).toHaveBeenCalledWith("https://example.com/pages.xml");
    expect(assertPublicHost).not.toHaveBeenCalledWith("https://evil.other/sitemap.xml");
  });

  it("falls back to robots.txt Sitemap directive when /sitemap.xml 404s", async () => {
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://example.com/robots.txt") {
        return new Response("User-agent: *\nSitemap: https://example.com/custom-index.xml\n", { status: 200 });
      }
      if (url === "https://example.com/custom-index.xml") {
        return new Response(`<urlset><url><loc>https://example.com/home</loc></url></urlset>`, { status: 200 });
      }
      return new Response("Not found", { status: 404 });
    }) as typeof fetch;

    const result = await discoverSitemapUrls({ domain: "example.com" });
    expect(result.sitemapUrl).toBe("https://example.com/custom-index.xml");
    expect(result.entries.map((e) => e.url)).toEqual(["https://example.com/home"]);
  });

  it("truncates results when exceeding maxUrls", async () => {
    global.fetch = vi.fn(async () =>
      new Response(
        `<urlset>
          <url><loc>https://example.com/1</loc></url>
          <url><loc>https://example.com/2</loc></url>
          <url><loc>https://example.com/3</loc></url>
        </urlset>`,
        { status: 200 },
      ),
    ) as typeof fetch;

    const result = await discoverSitemapUrls({ domain: "example.com", maxUrls: 2 });
    expect(result.entries).toHaveLength(2);
    expect(result.truncated).toBe(true);

    const seeds = await getSitemapSeedUrls("example.com", 2);
    expect(seeds).toEqual(["https://example.com/1", "https://example.com/2"]);
  });
});
