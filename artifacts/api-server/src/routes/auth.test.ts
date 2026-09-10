process.env.JWT_SECRET = "test-secret-for-google-auth";

import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const googleMocks = vi.hoisted(() => ({
  OAuth2Client: vi.fn(),
  verifyIdToken: vi.fn(),
}));

const dbMocks = vi.hoisted(() => ({
  select: vi.fn(),
  insert: vi.fn(),
}));

vi.mock("google-auth-library", () => ({
  OAuth2Client: googleMocks.OAuth2Client,
}));

vi.mock("@workspace/db", () => ({
  db: {
    select: dbMocks.select,
    insert: dbMocks.insert,
  },
  usersTable: {
    id: "id",
    phone: "phone",
    authProvider: "authProvider",
    authProviderId: "authProviderId",
    username: "username",
    usernameOnboarded: "usernameOnboarded",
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

describe("Phone authentication onboarding state", () => {
  const existingUser = {
    id: 42,
    username: "returning_fan",
    phone: "+15550100001",
    favoriteTeam: null,
    favoriteTeams: [],
    usernameOnboarded: true,
    createdAt: new Date(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("marks an existing phone account as returning", async () => {
    dbMocks.select.mockReturnValue({
      from: () => ({ where: async () => [existingUser] }),
    });

    const response = await request(makeApp())
      .post("/auth/verify-otp")
      .send({ phone: "+15550100001", code: "000000" });

    expect(response.status).toBe(200);
    expect(response.body.needsUsername).toBe(false);
    expect(response.body.user.username).toBe("returning_fan");
    expect(dbMocks.insert).not.toHaveBeenCalled();
  });

  it("keeps requiring username setup when an incomplete phone account signs in again", async () => {
    const incompleteUser = {
      ...existingUser,
      username: "155501000011234",
      usernameOnboarded: false,
    };
    dbMocks.select
      .mockReturnValueOnce({
        from: () => ({ where: async () => [] }),
      })
      .mockReturnValueOnce({
        from: () => ({ where: async () => [] }),
      })
      .mockReturnValueOnce({
        from: () => ({ where: async () => [incompleteUser] }),
      });
    dbMocks.insert.mockReturnValue({
      values: () => ({
        returning: async () => [incompleteUser],
      }),
    });

    const firstResponse = await request(makeApp())
      .post("/auth/verify-otp")
      .send({ phone: "+15550100001", code: "000000" });
    const secondResponse = await request(makeApp())
      .post("/auth/verify-otp")
      .send({ phone: "+15550100001", code: "000000" });

    expect(firstResponse.status).toBe(200);
    expect(firstResponse.body.needsUsername).toBe(true);
    expect(secondResponse.status).toBe(200);
    expect(secondResponse.body.needsUsername).toBe(true);
    expect(dbMocks.insert).toHaveBeenCalledTimes(1);
  });
});