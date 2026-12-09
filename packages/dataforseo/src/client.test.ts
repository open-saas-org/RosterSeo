import { afterEach, describe, expect, it, vi } from "vitest";
import { unwrapGoogleGotoUrl } from "./client";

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
