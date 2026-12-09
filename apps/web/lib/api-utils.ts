import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { projects, withUserContext } from "@rosterseo/db";
import { auth } from "@/lib/auth";

export type AuthedSession = NonNullable<Awaited<ReturnType<typeof auth.api.getSession>>>;

// Fixed-window per-user rate limit, applied in withAuth below so it covers
// the whole tenant-data API surface in one place rather than per-route.
// In-memory/per-process - fine for a single Railway instance (this app's
// deployment model), and still a real improvement over no limit at all;
// it just wouldn't add up correctly if this process is ever scaled out to
// multiple instances behind a load balancer.
const RATE_LIMIT_WINDOW_MS = Number(process.env.API_RATE_LIMIT_WINDOW_SECONDS || 60) * 1000;
const RATE_LIMIT_MAX = Number(process.env.API_RATE_LIMIT_MAX || 120);
const requestLog = new Map<string, number[]>();

function isRateLimited(userId: string): boolean {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  const timestamps = (requestLog.get(userId) ?? []).filter((t) => t > windowStart);
  timestamps.push(now);
  requestLog.set(userId, timestamps);
  return timestamps.length > RATE_LIMIT_MAX;
}

// Every Route Handler that touches tenant data should go through this rather
// than calling auth.api.getSession itself, so "no session -> 401" can't be
// forgotten on a new route. Postgres RLS (packages/db/drizzle) is the
// backstop for the same reason, on the DB side.
export function withAuth<Params extends Record<string, string>>(
  handler: (req: NextRequest, ctx: { params: Promise<Params> }, session: AuthedSession) => Promise<Response>,
) {
  return async (req: NextRequest, ctx: { params: Promise<Params> }) => {
    const session = await auth.api.getSession({ headers: req.headers });
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (isRateLimited(session.user.id)) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(RATE_LIMIT_WINDOW_MS / 1000) } },
      );
    }
    return handler(req, ctx, session);
  };
}

// Resolves a project only if the session's user belongs to the organization
// that owns it. Returns null on either "doesn't exist" or "not yours" -
// deliberately not distinguishing the two, so this can't be used to probe
// for other tenants' project IDs. Runs inside withUserContext so RLS (not
// just this app-level join) is the thing actually enforcing that - this
// query would return the row even without the RLS policy in place, since
// it's not scoped by user itself, so the transaction context is load-bearing
// here, not decorative.
export async function requireProjectAccess(projectId: string, userId: string) {
  return withUserContext(userId, async (tx) => {
    const [project] = await tx.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    return project ?? null;
  });
}
