import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { sendSmtpMail } from "@rosterseo/email";
import { db, schema, organizations, organizationMembers, withUserContext } from "@rosterseo/db";
import { getPostHogServerClient } from "@/lib/posthog-server";
import { isSelfHosted } from "@/lib/self-hosted";

// System transactional email (password reset, email verification) - separate
// from packages/email's per-user outreach SMTP (that's each user's own
// connected mailbox; this is the app's own "from" address). Reads
// SYSTEM_SMTP_* instead of failing hard when unset, so local/dev and
// self-hosted installs that haven't configured it yet just get the link
// logged instead of a crash on signup/login.
async function sendSystemEmail(params: { to: string; subject: string; text: string }): Promise<void> {
  const host = process.env.SYSTEM_SMTP_HOST;
  const port = process.env.SYSTEM_SMTP_PORT;
  const username = process.env.SYSTEM_SMTP_USER;
  const password = process.env.SYSTEM_SMTP_PASS;
  const fromEmail = process.env.SYSTEM_SMTP_FROM_EMAIL;

  if (!host || !port || !username || !password || !fromEmail) {
    console.warn(
      `[auth email] SYSTEM_SMTP_* is not configured - "${params.subject}" to ${params.to} was not sent:\n${params.text}`,
    );
    return;
  }

  await sendSmtpMail(
    { host, port: Number(port), username, password, fromEmail, fromName: process.env.SYSTEM_SMTP_FROM_NAME },
    { to: params.to, subject: params.subject, body: params.text },
  );
}

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema,
  }),
  emailAndPassword: {
    enabled: true,
    sendResetPassword: async ({ user, url }) => {
      await sendSystemEmail({
        to: user.email,
        subject: "Reset your RosterSEO password",
        text: `Click the link below to reset your password:\n\n${url}\n\nIf you didn't request this, you can safely ignore this email.`,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendSystemEmail({
        to: user.email,
        subject: "Verify your RosterSEO email",
        text: `Click the link below to verify your email address:\n\n${url}`,
      });
    },
  },
  rateLimit: {
    window: 10,
    max: 100,
    // The blanket 100-req/10s window above covers every auth endpoint
    // uniformly, which in practice means no real limit on repeated login
    // attempts specifically - up to 100 password guesses against one
    // account in 10 seconds. Sign-in/sign-up get a much tighter window
    // (better-auth keys rate-limit state by IP+path, so this only throttles
    // repeated attempts, not a legitimate user's normal usage elsewhere).
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-up/email": { window: 60, max: 5 },
    },
  },
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
  databaseHooks: {
    user: {
      create: {
        // There's no "invite teammates to my org" flow yet (that's later
        // PRD 5.9 work) - every signup gets its own single-member
        // organization, so org == account for now. Runs inside
        // withUserContext(user.id, ...) because packages/db/drizzle/
        // 0004_org_signup_bootstrap_rls.sql's RLS policies require it:
        // the organization_members insert is only allowed when its
        // user_id matches the active session context, which for a brand
        // new signup is this user creating their own first row.
        after: async (user) => {
          const slug = `${user.email
            .split("@")[0]!
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")}-${user.id.slice(0, 6)}`;

          // The org id is generated here rather than left to the DB's
          // defaultRandom() + .returning(), because RLS gates RETURNING
          // against the table's SELECT policy too - a brand new org has
          // no organization_members row yet, so it isn't SELECT-visible
          // to itself the instant it's inserted, and .returning() would
          // fail with "new row violates row-level security policy" even
          // though the INSERT itself is allowed. Knowing the id upfront
          // means we never need to read it back.
          const orgId = crypto.randomUUID();

          await withUserContext(user.id, async (tx) => {
            await tx.insert(organizations).values({
              id: orgId,
              name: `${user.name || user.email}'s Workspace`,
              slug,
              // Hosted mode: every new signup gets a real 14-day trial of
              // Pro-level limits (apps/web/lib/plans.ts), not the default
              // "free" planId/"active" status columns default to - those
              // defaults are what a self-hosted org keeps forever, since
              // none of this is ever read there (self-hosted stays
              // fully-featured with no plan concept at all).
              ...(isSelfHosted() ? {} : { planId: "trial", subscriptionStatus: "trialing", trialEndsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000) }),
            });
            await tx.insert(organizationMembers).values({
              organizationId: orgId,
              userId: user.id,
              role: "owner",
            });
          });

          getPostHogServerClient()?.capture({
            distinctId: user.id,
            event: "user_signed_up",
          });
        },
      },
    },
  },
});
