process.env.JWT_SECRET = "test-secret-for-google-auth";

import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const googleMocks = vi.hoisted(() => ({
  OAuth2Client: vi.fn(),
  verifyIdToken: vi.fn(),
}));

vi.mock("google-auth-library", () => ({
  OAuth2Client: googleMocks.OAuth2Client,
}));

vi.mock("@workspace/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
  },
  usersTable: {
    id: "id",
    phone: "phone",
    authProvider: "authProvider",
    authProviderId: "authProviderId",
    username: "username",
  },
}));

import authRouter, { getGoogleAudiences } from "./auth";

const googleKeys = [
  "GOOGLE_CLIENT_ID",
  "GOOGLE_IOS_CLIENT_ID",
  "GOOGLE_ANDROID_CLIENT_ID",
  "EXPO_PUBLIC_GOOGLE_CLIENT_ID",
  "EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID",
  "EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID",
  "builderpmjamie_google_client_id",
] as const;

const originalGoogleEnv = Object.fromEntries(
  googleKeys.map((key) => [key, process.env[key]])
);

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.log = { error: vi.fn() } as never;
    next();
  });
  app.use(authRouter);
  return app;
}

describe("Google authentication configuration", () => {
  beforeEach(() => {
    for (const key of googleKeys) delete process.env[key];
    googleMocks.OAuth2Client.mockImplementation(function OAuth2Client() {
      return { verifyIdToken: googleMocks.verifyIdToken };
    });
    googleMocks.verifyIdToken.mockReset();
  });

  afterEach(() => {
    for (const key of googleKeys) {
      const originalValue = originalGoogleEnv[key];
      if (originalValue === undefined) delete process.env[key];
      else process.env[key] = originalValue;
    }
    vi.clearAllMocks();
  });

  it("collects configured web and iOS audiences without duplicates", () => {
    expect(
      getGoogleAudiences({
        GOOGLE_CLIENT_ID: "web-client",
        EXPO_PUBLIC_GOOGLE_CLIENT_ID: "web-client",
        EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: "ios-client",
      })
    ).toEqual(["web-client", "ios-client"]);
  });

  it("reports a helpful 503 when no Google client ID is configured", async () => {
    const response = await request(makeApp())
      .post("/auth/google")
      .send({ idToken: "test-token" });

    expect(response.status).toBe(503);
    expect(response.body.error).toContain("Try phone or Apple sign-in");
    expect(googleMocks.verifyIdToken).not.toHaveBeenCalled();
  });

  it("accepts both configured web and iOS audiences when verifying a token", async () => {
    process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID = "web-client";
    process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = "ios-client";
    process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID = "android-client";
    googleMocks.verifyIdToken.mockRejectedValueOnce(new Error("token rejected"));

    const response = await request(makeApp())
      .post("/auth/google")
      .send({ idToken: "invalid-token" });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "Invalid Google token" });
    expect(googleMocks.verifyIdToken).toHaveBeenCalledWith({
      idToken: "invalid-token",
      audience: ["web-client", "ios-client", "android-client"],
    });
  });
});