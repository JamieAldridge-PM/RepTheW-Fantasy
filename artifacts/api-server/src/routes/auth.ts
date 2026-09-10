import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { signToken } from "../lib/auth.js";

const router: IRouter = Router();

const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_VERIFY_SERVICE_SID = process.env.TWILIO_VERIFY_SERVICE_SID;
const APPLE_CLIENT_ID = process.env.APPLE_CLIENT_ID;
const APPLE_TEAM_ID = process.env.APPLE_TEAM_ID;
const APPLE_KEY_ID = process.env.APPLE_KEY_ID;
const APPLE_PRIVATE_KEY = process.env.APPLE_PRIVATE_KEY;

function twilioConfigured(): boolean {
  return !!(TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN && TWILIO_VERIFY_SERVICE_SID);
}

/**
 * Return the Google OAuth client IDs whose ID tokens this API can accept.
 *
 * Canonical server-only names are preferred. The public variables are
 * compatible fallbacks for the existing Expo configuration: OAuth client IDs
 * identify an application and are not credentials. The legacy project secret
 * keeps existing deployments working while the canonical name is adopted.
 */
export function getGoogleAudiences(
  env: NodeJS.ProcessEnv = process.env
): string[] {
  return [
    env.GOOGLE_CLIENT_ID,
    env.EXPO_PUBLIC_GOOGLE_CLIENT_ID,
    env.builderpmjamie_google_client_id,
    env.GOOGLE_IOS_CLIENT_ID,
    env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
    env.GOOGLE_ANDROID_CLIENT_ID,
    env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
  ].filter((value): value is string => Boolean(value?.trim()))
    .filter((value, index, values) => values.indexOf(value) === index);
}

function googleConfigured(): boolean {
  return getGoogleAudiences().length > 0;
}

function appleConfigured(): boolean {
  return !!(APPLE_CLIENT_ID && APPLE_TEAM_ID && APPLE_KEY_ID && APPLE_PRIVATE_KEY);
}

function generateUsername(base: string): string {
  const clean = base.replace(/[^a-zA-Z0-9]/g, "").slice(0, 16) || "fan";
  return `${clean}${Math.floor(Math.random() * 9000) + 1000}`;
}

async function upsertUserByProvider(
  provider: "phone" | "google" | "apple",
  providerId: string,
  fields: { email?: string; phone?: string; username?: string }
) {
  const whereClause =
    provider === "phone"
      ? eq(usersTable.phone, providerId)
      : and(
          eq(usersTable.authProvider, provider),
          eq(usersTable.authProviderId, providerId)
        );

  const existing = await db
    .select()
    .from(usersTable)
    .where(whereClause);

  if (existing.length > 0) {
    return existing[0];
  }

  const username = fields.username ?? generateUsername(fields.email ?? providerId);

  const uniqueUsername = await ensureUniqueUsername(username);

  const inserted = await db
    .insert(usersTable)
    .values({
      username: uniqueUsername,
      email: fields.email ?? null,
      phone: fields.phone ?? null,
      authProvider: provider,
      authProviderId: provider === "phone" ? null : providerId,
      favoriteTeams: [],
      usernameOnboarded: provider !== "phone",
    })
    .returning();

  return inserted[0];
}

async function ensureUniqueUsername(base: string): Promise<string> {
  let candidate = base;
  let attempts = 0;
  while (attempts < 10) {
    const existing = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.username, candidate));
    if (existing.length === 0) return candidate;
    candidate = `${base}${Math.floor(Math.random() * 9000) + 1000}`;
    attempts++;
  }
  return `${base}${Date.now()}`;
}

const DEV_OTP_CODE = "000000";
const isDev = process.env.NODE_ENV !== "production";

const DEV_PHONES = new Set(["+15550100001", "+15550100002", "+15550100003"]);

router.post("/auth/send-otp", async (req, res): Promise<void> => {
  const { phone } = req.body as { phone?: string };
  if (!phone) {
    res.status(400).json({ error: "phone is required" });
    return;
  }

  if (isDev && DEV_PHONES.has(phone)) {
    req.log.info({ phone }, `DEV MODE: OTP bypassed for test number — use code ${DEV_OTP_CODE}`);
    res.json({ message: "OTP sent (dev mode)" });
    return;
  }

  if (!twilioConfigured()) {
    if (isDev) {
      req.log.info({ phone }, `DEV MODE: OTP bypassed (Twilio not configured) — use code ${DEV_OTP_CODE}`);
      res.json({ message: "OTP sent (dev mode)" });
      return;
    }
    res.status(503).json({ error: "Phone authentication is not configured" });
    return;
  }

  try {
    const twilio = (await import("twilio")).default;
    const client = twilio(TWILIO_ACCOUNT_SID!, TWILIO_AUTH_TOKEN!);
    await client.verify.v2
      .services(TWILIO_VERIFY_SERVICE_SID!)
      .verifications.create({ to: phone, channel: "sms" });
    res.json({ message: "OTP sent" });
  } catch (err) {
    req.log.error({ err }, "Failed to send OTP");
    res.status(500).json({ error: "Failed to send OTP" });
  }
});

router.post("/auth/verify-otp", async (req, res): Promise<void> => {
  const { phone, code, username } = req.body as {
    phone?: string;
    code?: string;
    username?: string;
  };

  if (!phone || !code) {
    res.status(400).json({ error: "phone and code are required" });
    return;
  }

  if (isDev && DEV_PHONES.has(phone)) {
    if (code !== DEV_OTP_CODE) {
      res.status(400).json({ error: "Invalid code. In dev mode use 000000" });
      return;
    }
    const user = await upsertUserByProvider("phone", phone, { phone, username });
    const token = signToken({ userId: user!.id, username: user!.username });
    res.json({ token, user, needsUsername: !user!.usernameOnboarded });
    return;
  }

  if (!twilioConfigured()) {
    if (isDev) {
      if (code !== DEV_OTP_CODE) {
        res.status(400).json({ error: "Invalid code. In dev mode use 000000" });
        return;
      }
      const user = await upsertUserByProvider("phone", phone, { phone, username });
      const token = signToken({ userId: user!.id, username: user!.username });
      res.json({ token, user, needsUsername: !user!.usernameOnboarded });
      return;
    }
    res.status(503).json({ error: "Phone authentication is not configured" });
    return;
  }

  try {
    const twilio = (await import("twilio")).default;
    const client = twilio(TWILIO_ACCOUNT_SID!, TWILIO_AUTH_TOKEN!);
    const check = await client.verify.v2
      .services(TWILIO_VERIFY_SERVICE_SID!)
      .verificationChecks.create({ to: phone, code });

    if (check.status !== "approved") {
      res.status(400).json({ error: "Invalid or expired code" });
      return;
    }

    const user = await upsertUserByProvider("phone", phone, { phone, username });
    const token = signToken({ userId: user!.id, username: user!.username });
    res.json({ token, user, needsUsername: !user!.usernameOnboarded });
  } catch (err) {
    req.log.error({ err }, "Failed to verify OTP");
    res.status(500).json({ error: "Failed to verify OTP" });
  }
});

router.post("/auth/google", async (req, res): Promise<void> => {
  const audiences = getGoogleAudiences();
  if (!googleConfigured()) {
    req.log.error(
      { configuredGoogleAudienceCount: 0 },
      "Google sign-in is unavailable because no client ID is configured"
    );
    res.status(503).json({
      error: "Google sign-in is not available right now. Try phone or Apple sign-in.",
    });
    return;
  }

  const { idToken, username } = req.body as {
    idToken?: string;
    username?: string;
  };

  if (!idToken) {
    res.status(400).json({ error: "idToken is required" });
    return;
  }

  try {
    const { OAuth2Client } = await import("google-auth-library");
    const client = new OAuth2Client();
    const ticket = await client.verifyIdToken({
      idToken,
      audience: audiences,
    });
    const payload = ticket.getPayload();
    if (!payload || !payload.sub) {
      res.status(400).json({ error: "Invalid Google token" });
      return;
    }

    const user = await upsertUserByProvider("google", payload.sub, {
      email: payload.email,
      username: username ?? payload.name,
    });
    const token = signToken({ userId: user!.id, username: user!.username });
    res.json({ token, user });
  } catch (err) {
    req.log.error(
      {
        err,
        configuredGoogleAudienceCount: audiences.length,
      },
      "Failed to verify Google ID token"
    );
    res.status(400).json({ error: "Invalid Google token" });
  }
});

router.post("/auth/apple", async (req, res): Promise<void> => {
  if (!appleConfigured()) {
    res.status(503).json({ error: "Apple authentication is not configured" });
    return;
  }

  const { identityToken, username } = req.body as {
    identityToken?: string;
    username?: string;
  };

  if (!identityToken) {
    res.status(400).json({ error: "identityToken is required" });
    return;
  }

  try {
    const jwksClient = (await import("jwks-rsa")).default;
    const jwt = (await import("jsonwebtoken")).default;

    const header = JSON.parse(
      Buffer.from(identityToken.split(".")[0], "base64url").toString()
    ) as { kid: string; alg: string };

    const keyClient = jwksClient({
      jwksUri: "https://appleid.apple.com/auth/keys",
      cache: true,
      rateLimit: true,
    });

    const key = await keyClient.getSigningKey(header.kid);
    const publicKey = key.getPublicKey();

    const decoded = jwt.verify(identityToken, publicKey, {
      algorithms: ["RS256"],
      audience: APPLE_CLIENT_ID,
      issuer: "https://appleid.apple.com",
    }) as { sub: string; email?: string };

    const user = await upsertUserByProvider("apple", decoded.sub, {
      email: decoded.email,
      username: username ?? decoded.email?.split("@")[0],
    });
    const token = signToken({ userId: user!.id, username: user!.username });
    res.json({ token, user });
  } catch (err) {
    req.log.error({ err }, "Failed to verify Apple token");
    res.status(400).json({ error: "Invalid Apple token" });
  }
});

export default router;
