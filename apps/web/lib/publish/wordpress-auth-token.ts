import crypto from "node:crypto";

type WordPressAuthPayload = {
  projectId: string;
  userId: string;
  siteOrigin: string;
  exp: number;
};

function getSigningSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET || process.env.CREDENTIAL_ENCRYPTION_KEY;
  if (!secret) {
    throw new Error("BETTER_AUTH_SECRET is required to sign WordPress authorization tokens.");
  }
  return secret;
}

export function signWordPressAuthToken(payload: Omit<WordPressAuthPayload, "exp">, ttlMs = 15 * 60 * 1000): string {
  const full: WordPressAuthPayload = { ...payload, exp: Date.now() + ttlMs };
  const encoded = Buffer.from(JSON.stringify(full)).toString("base64url");
  const sig = crypto.createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyWordPressAuthToken(token: string): WordPressAuthPayload | null {
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as WordPressAuthPayload;
    if (!parsed.projectId || !parsed.userId || !parsed.siteOrigin || typeof parsed.exp !== "number") {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
