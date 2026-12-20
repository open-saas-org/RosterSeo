import { and, asc, eq, sql } from "drizzle-orm";
import {
  crawlStatusRuns,
  crawlStatusUrls,
  decryptSecret,
  encryptSecret,
  googleConnections,
  projects,
  withUserContext,
} from "@rosterseo/db";
import {
  GoogleReauthRequiredError,
  GscQuotaExceededError,
  inspectSearchConsoleUrl,
  refreshAccessToken,
} from "@rosterseo/google";

const SWEEP_CONCURRENCY = 2;
const PACING_DELAY_MS = 350;
const CANCEL_CHECK_INTERVAL = 5;
const GOOGLE_TOKEN_EXPIRY_BUFFER_MS = 5 * 60 * 1000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getValidGoogleAccessToken(
  userId: string,
  connection: typeof googleConnections.$inferSelect,
): Promise<string> {
  if (connection.expiresAt.getTime() - GOOGLE_TOKEN_EXPIRY_BUFFER_MS > Date.now()) {
    return decryptSecret(connection.accessToken);
  }

  try {
    const refreshed = await refreshAccessToken(decryptSecret(connection.refreshToken));
    await withUserContext(userId, (tx) =>
      tx
        .update(googleConnections)
        .set({
          accessToken: encryptSecret(refreshed.accessToken),
          expiresAt: refreshed.expiresAt,
          needsReconnect: false,
        })
        .where(eq(googleConnections.id, connection.id)),
    );
    connection.accessToken = encryptSecret(refreshed.accessToken);
    connection.expiresAt = refreshed.expiresAt;
    connection.needsReconnect = false;
    return refreshed.accessToken;
  } catch (err) {
    if (err instanceof GoogleReauthRequiredError) {
      await withUserContext(userId, (tx) =>
        tx.update(googleConnections).set({ needsReconnect: true }).where(eq(googleConnections.id, connection.id)),
      );
    }
    throw err;
  }
}

async function markRunFailed(userId: string, runId: string, errorMessage: string): Promise<void> {
  await withUserContext(userId, (tx) =>
    tx
      .update(crawlStatusRuns)
      .set({ status: "failed", errorMessage, completedAt: new Date() })
      .where(eq(crawlStatusRuns.id, runId)),
  );
}

/**
 * Background sweep that inspects cached sitemap URLs through Google Search
 * Console's URL Inspection API with gentle concurrency and quota handling.
 */
export async function runCrawlStatusSweep(payload: {
  runId: string;
  projectId: string;
  userId: string;
  maxChecks: number;
  staleAfterDays: number;
}): Promise<void> {
  const { runId, projectId, userId, maxChecks, staleAfterDays } = payload;

  const setup = await withUserContext(userId, async (tx) => {
    const [project] = await tx
      .select({
        id: projects.id,
        organizationId: projects.organizationId,
        domain: projects.domain,
        gscPropertyId: projects.gscPropertyId,
      })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);

    if (!project) return { project: null, connection: null };

    const [connection] = await tx
      .select()
      .from(googleConnections)
      .where(and(eq(googleConnections.organizationId, project.organizationId), eq(googleConnections.service, "gsc")))
      .limit(1);

    return { project, connection: connection ?? null };
  });

  if (!setup.project) {
    await markRunFailed(userId, runId, "Project not found.");
    return;
  }

  if (!setup.connection || setup.connection.needsReconnect) {
    await markRunFailed(userId, runId, "Google Search Console is not connected or needs reconnecting.");
    return;
  }

  if (!setup.project.gscPropertyId) {
    await markRunFailed(userId, runId, "No Google Search Console property is selected for this project.");
    return;
  }

  const gscPropertyId = setup.project.gscPropertyId;
  const gscConnection = setup.connection;

  const allUrls = await withUserContext(userId, (tx) =>
    tx
      .select({
        id: crawlStatusUrls.id,
        url: crawlStatusUrls.url,
        lastCheckedAt: crawlStatusUrls.lastCheckedAt,
        createdAt: crawlStatusUrls.createdAt,
      })
      .from(crawlStatusUrls)
      .where(eq(crawlStatusUrls.projectId, projectId))
      .orderBy(asc(crawlStatusUrls.createdAt)),
  );

  const staleCutoff = staleAfterDays === 0 ? Number.POSITIVE_INFINITY : Date.now() - staleAfterDays * 86_400_000;
  const unchecked = allUrls.filter((row) => row.lastCheckedAt === null);
  const stale = allUrls
    .filter((row) => row.lastCheckedAt !== null && row.lastCheckedAt.getTime() < staleCutoff)
    .sort((a, b) => a.lastCheckedAt!.getTime() - b.lastCheckedAt!.getTime());

  const candidates = [...unchecked, ...stale].slice(0, maxChecks);
  const urlsSkipped = Math.max(0, allUrls.length - candidates.length);

  await withUserContext(userId, (tx) =>
    tx
      .update(crawlStatusRuns)
      .set({
        status: "running",
        urlsTotal: candidates.length,
        urlsChecked: 0,
        urlsSkipped,
        errorMessage: null,
      })
      .where(eq(crawlStatusRuns.id, runId)),
  );

  if (candidates.length === 0) {
    await withUserContext(userId, (tx) =>
      tx.update(crawlStatusRuns).set({ status: "completed", completedAt: new Date() }).where(eq(crawlStatusRuns.id, runId)),
    );
    return;
  }

  // Serializes token refresh across concurrent workers so both don't refresh simultaneously.
  let tokenPromise: Promise<string> | null = null;
  async function getToken(): Promise<string> {
    if (!tokenPromise) {
      tokenPromise = getValidGoogleAccessToken(userId, gscConnection).finally(() => {
        tokenPromise = null;
      });
    }
    return tokenPromise;
  }

  let nextIndex = 0;
  let processedSinceCancelCheck = 0;
  let stopReason: null | "cancelled" | "quota_paused" | "reauth" = null;

  async function worker() {
    while (stopReason === null) {
      const idx = nextIndex++;
      if (idx >= candidates.length) return;
      const row = candidates[idx]!;

      processedSinceCancelCheck += 1;
      if (processedSinceCancelCheck >= CANCEL_CHECK_INTERVAL) {
        processedSinceCancelCheck = 0;
        const [run] = await withUserContext(userId, (tx) =>
          tx.select({ status: crawlStatusRuns.status }).from(crawlStatusRuns).where(eq(crawlStatusRuns.id, runId)).limit(1),
        );
        if (!run || run.status === "cancelled") {
          stopReason = "cancelled";
          return;
        }
      }

      try {
        const accessToken = await getToken();
        const summary = await inspectSearchConsoleUrl(accessToken, gscPropertyId, row.url);
        const now = new Date();
        await withUserContext(userId, async (tx) => {
          await tx
            .update(crawlStatusUrls)
            .set({
              status: summary.indexStatus,
              verdict: summary.verdict,
              coverageState: summary.coverageState,
              indexingState: summary.indexingState,
              pageFetchState: summary.pageFetchState,
              robotsTxtState: summary.robotsTxtState,
              crawledAs: summary.crawledAs,
              lastCrawledAt: summary.lastCrawlTime,
              googleCanonical: summary.googleCanonical,
              userCanonical: summary.userCanonical,
              referringUrls: summary.referringUrls,
              sitemaps: summary.sitemaps,
              inspectionResultLink: summary.inspectionResultLink,
              mobileVerdict: summary.mobileVerdict,
              mobileIssues: summary.mobileIssues,
              richResultsVerdict: summary.richResultsVerdict,
              richResultsItems: summary.richResultsItems,
              lastError: null,
              lastCheckedAt: now,
              updatedAt: now,
            })
            .where(eq(crawlStatusUrls.id, row.id));
          await tx
            .update(crawlStatusRuns)
            .set({ urlsChecked: sql`${crawlStatusRuns.urlsChecked} + 1` })
            .where(eq(crawlStatusRuns.id, runId));
        });
      } catch (err) {
        if (err instanceof GscQuotaExceededError) {
          stopReason = "quota_paused";
          return;
        }
        if (err instanceof GoogleReauthRequiredError) {
          stopReason = "reauth";
          return;
        }
        const message = err instanceof Error ? err.message : String(err);
        const now = new Date();
        await withUserContext(userId, async (tx) => {
          await tx
            .update(crawlStatusUrls)
            .set({
              lastError: message.slice(0, 500),
              lastCheckedAt: now,
              updatedAt: now,
            })
            .where(eq(crawlStatusUrls.id, row.id));
          await tx
            .update(crawlStatusRuns)
            .set({ urlsChecked: sql`${crawlStatusRuns.urlsChecked} + 1` })
            .where(eq(crawlStatusRuns.id, runId));
        });
      }

      if (stopReason === null && nextIndex < candidates.length) {
        await sleep(PACING_DELAY_MS);
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(SWEEP_CONCURRENCY, candidates.length) }, () => worker()),
  );

  const completedAt = new Date();
  if (stopReason === "cancelled") {
    await withUserContext(userId, (tx) =>
      tx.update(crawlStatusRuns).set({ completedAt }).where(eq(crawlStatusRuns.id, runId)),
    );
  } else if (stopReason === "quota_paused") {
    await withUserContext(userId, (tx) =>
      tx
        .update(crawlStatusRuns)
        .set({
          status: "quota_paused",
          errorMessage:
            "Google Search Console daily URL inspection quota reached. Remaining URLs can be checked once quota resets.",
          completedAt,
        })
        .where(eq(crawlStatusRuns.id, runId)),
    );
  } else if (stopReason === "reauth") {
    await withUserContext(userId, (tx) =>
      tx
        .update(crawlStatusRuns)
        .set({
          status: "failed",
          errorMessage: "Google Search Console access was revoked. Reconnect Google on the Integrations page.",
          completedAt,
        })
        .where(eq(crawlStatusRuns.id, runId)),
    );
  } else {
    await withUserContext(userId, (tx) =>
      tx.update(crawlStatusRuns).set({ status: "completed", completedAt }).where(eq(crawlStatusRuns.id, runId)),
    );
  }
}
