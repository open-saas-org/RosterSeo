import { eq } from "drizzle-orm";
import { googleConnections, withUserContext } from "@rosterseo/db";
import { isGoogleOAuthConfigured } from "@rosterseo/google";
import { toConnectionStatus } from "@/lib/google-connection-status";
import { getValidAccessToken } from "@/lib/google-token";

export type ProjectGscContextResult =
  | {
      ok: true;
      conn: typeof googleConnections.$inferSelect;
      propertyId: string;
      accessToken: string;
    }
  | {
      ok: false;
      reason: "not_configured" | "not_connected" | "needs_reconnect" | "missing_property";
    };

export async function getProjectGscContext(
  userId: string,
  project: { organizationId: string; gscPropertyId: string | null },
): Promise<ProjectGscContextResult> {
  if (!isGoogleOAuthConfigured()) {
    return { ok: false, reason: "not_configured" };
  }

  const connections = await withUserContext(userId, (tx) =>
    tx.select().from(googleConnections).where(eq(googleConnections.organizationId, project.organizationId)),
  );
  const conn = connections.find((c) => c.service === "gsc");
  const status = toConnectionStatus(conn, project.gscPropertyId, "gsc");

  if (!conn || status.status === "not_connected") {
    return { ok: false, reason: "not_connected" };
  }
  if (status.status === "needs_reconnect") {
    return { ok: false, reason: "needs_reconnect" };
  }
  if (!status.propertyId) {
    return { ok: false, reason: "missing_property" };
  }

  const accessToken = await getValidAccessToken(userId, conn);
  return {
    ok: true,
    conn,
    propertyId: status.propertyId,
    accessToken,
  };
}
