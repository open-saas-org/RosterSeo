import { describe, expect, it, vi } from "vitest";

// merchant-center.ts's own comment flags these functions as "not yet
// live-tested end-to-end against a real Merchant Center account" - no real
// account is available to verify against, so these tests mock `googleapis`
// itself and check the query-building, pagination, and per-date aggregation
// logic the way a real account's responses would exercise it.
const accountsListMock = vi.fn();
const registerGcpMock = vi.fn();
const reportsSearchMock = vi.fn();

vi.mock("googleapis", () => ({
  google: {
    auth: {
      OAuth2: class {
        setCredentials() {}
      },
    },
    merchantapi: (opts: { version: string }) =>
      opts.version === "accounts_v1"
        ? { accounts: { list: accountsListMock, developerRegistration: { registerGcp: registerGcpMock } } }
        : { accounts: { reports: { search: reportsSearchMock } } },
  },
}));

const {
  listMerchantAccounts,
  registerMerchantApiDeveloper,
  getMerchantProductPerformance,
  getMerchantProductPerformanceForProduct,
} = await import("./merchant-center");

describe("listMerchantAccounts", () => {
  it("maps accounts and falls back accountId/name from the resource name", async () => {
    accountsListMock.mockResolvedValue({
      data: {
        accounts: [
          { name: "accounts/111", accountId: "111", accountName: "Acme Store" },
          { name: "accounts/222" },
          { accountId: "333", accountName: "No resource name" },
        ],
      },
    });

    expect(await listMerchantAccounts("token")).toEqual([
      { id: "accounts/111", accountId: "111", name: "Acme Store" },
      { id: "accounts/222", accountId: "222", name: "accounts/222" },
    ]);
  });

  it("returns an empty array when the response has no accounts", async () => {
    accountsListMock.mockResolvedValue({ data: {} });
    expect(await listMerchantAccounts("token")).toEqual([]);
  });
});

describe("registerMerchantApiDeveloper", () => {
  it("registers the GCP project against the given account and returns the account resource name", async () => {
    registerGcpMock.mockResolvedValue({});

    const accountName = await registerMerchantApiDeveloper("token", "123456", "dev@example.com");

    expect(accountName).toBe("accounts/123456");
    expect(registerGcpMock).toHaveBeenCalledWith({
      name: "accounts/123456/developerRegistration",
      requestBody: { developerEmail: "dev@example.com" },
    });
  });
});

describe("getMerchantProductPerformance", () => {
  it("builds the date-range query, follows pageToken pagination, and aggregates rows sharing a date", async () => {
    reportsSearchMock
      .mockResolvedValueOnce({
        data: {
          results: [
            { productPerformanceView: { date: { year: 2026, month: 1, day: 1 }, clicks: 2, impressions: 10, conversions: 1 } },
            { productPerformanceView: { date: { year: 2026, month: 1, day: 1 }, clicks: 3, impressions: 20, conversions: 0 } },
          ],
          nextPageToken: "page2",
        },
      })
      .mockResolvedValueOnce({
        data: { results: [{ productPerformanceView: { date: { year: 2026, month: 1, day: 2 }, clicks: 1, impressions: 5, conversions: 1 } }] },
      });

    const rows = await getMerchantProductPerformance("token", "accounts/111", "2026-01-01", "2026-01-02");

    expect(reportsSearchMock).toHaveBeenCalledTimes(2);
    expect(reportsSearchMock.mock.calls[0]![0]).toMatchObject({
      parent: "accounts/111",
      requestBody: expect.objectContaining({
        query: expect.stringContaining("WHERE date BETWEEN '2026-01-01' AND '2026-01-02'"),
        pageSize: 1000,
        pageToken: undefined,
      }),
    });
    expect(reportsSearchMock.mock.calls[1]![0]).toMatchObject({ requestBody: expect.objectContaining({ pageToken: "page2" }) });

    expect(rows).toEqual([
      { date: "2026-01-01", clicks: 5, impressions: 30, conversions: 1, ctr: 5 / 30 },
      { date: "2026-01-02", clicks: 1, impressions: 5, conversions: 1, ctr: 1 / 5 },
    ]);
  });

  it("skips rows with an incomplete report date", async () => {
    reportsSearchMock.mockResolvedValueOnce({
      data: { results: [{ productPerformanceView: { date: { year: 2026, month: 1 }, clicks: 1, impressions: 1 } }] },
    });

    expect(await getMerchantProductPerformance("token", "accounts/111", "2026-01-01", "2026-01-31")).toEqual([]);
  });
});

describe("getMerchantProductPerformanceForProduct", () => {
  it("filters the query by title and escapes single quotes", async () => {
    reportsSearchMock.mockResolvedValueOnce({ data: { results: [] } });

    await getMerchantProductPerformanceForProduct("token", "accounts/111", "Bob's Burger T-Shirt", "2026-01-01", "2026-01-31");

    expect(reportsSearchMock).toHaveBeenCalledWith({
      parent: "accounts/111",
      requestBody: expect.objectContaining({ query: expect.stringContaining("title = 'Bob''s Burger T-Shirt'") }),
    });
  });
});
