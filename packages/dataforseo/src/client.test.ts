import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveLocationCode, unwrapGoogleGotoUrl } from "./client";

describe("resolveLocationCode", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolves common countries and aliases without calling fetch", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await resolveLocationCode("India")).toBe(2356);
    expect(await resolveLocationCode("London, UK")).toBe(2826);
    expect(await resolveLocationCode("New York, USA")).toBe(2840);
    expect(await resolveLocationCode("Canada")).toBe(2124);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("falls back to US without calling fetch when allowNetwork is false", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await resolveLocationCode("Atlantis", { allowNetwork: false })).toBe(2840);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("unwrapGoogleGotoUrl", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("leaves non-google /goto URLs unchanged", async () => {
    const res = await unwrapGoogleGotoUrl("https://example.com/page", "example.com");
    expect(res).toEqual({ url: "https://example.com/page", domain: "example.com" });
  });

  it("resolves google.com/goto redirect Location header to real competitor URL and domain", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: "https://www.worshipchords.com/another-in-the-fire" },
      }),
    );

    const res = await unwrapGoogleGotoUrl("https://google.com/goto?url=CAES123", "google.com");
    expect(res).toEqual({
      url: "https://www.worshipchords.com/another-in-the-fire",
      domain: "worshipchords.com",
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://www.google.com/goto?url=CAES123",
      expect.objectContaining({ method: "HEAD", redirect: "manual" }),
    );
  });

  it("falls back safely when fetch fails", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network error"));
    const res = await unwrapGoogleGotoUrl("https://google.com/goto?url=CAES123", "google.com");
    expect(res).toEqual({ url: "https://google.com/goto?url=CAES123", domain: "google.com" });
  });
});
