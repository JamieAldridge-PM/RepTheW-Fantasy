process.env.JWT_SECRET = "test-secret-for-user-routes";

import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMocks = vi.hoisted(() => ({
  selectWhere: vi.fn(),
  updateSet: vi.fn(),
  updateReturning: vi.fn(),
}));

vi.mock("@workspace/db", () => ({
  usersTable: {
    id: "id",
    username: "username",
    usernameOnboarded: "usernameOnboarded",
  },
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({ where: dbMocks.selectWhere })),
    })),
    update: vi.fn(() => ({
      set: dbMocks.updateSet.mockImplementation(() => ({
        where: vi.fn(() => ({ returning: dbMocks.updateReturning })),
      })),
    })),
  },
}));

import usersRouter from "./users";
import { signToken } from "../lib/auth";

const authorization = `Bearer ${signToken({ userId: 7, username: "old_name" })}`;

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.log = { error: vi.fn() } as never;
    next();
  });
  app.use(usersRouter);
  return app;
}

describe("PATCH /users/me", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dbMocks.selectWhere.mockResolvedValue([]);
    dbMocks.updateReturning.mockResolvedValue([
      { id: 7, username: "new_name", favoriteTeams: [], createdAt: new Date() },
    ]);
  });

  it("normalizes and saves a valid username", async () => {
    const response = await request(makeApp())
      .patch("/users/me")
      .set("Authorization", authorization)
      .send({ username: "  New_Name  " });

    expect(response.status).toBe(200);
    expect(response.body.username).toBe("new_name");
    expect(dbMocks.updateSet).toHaveBeenCalledWith({
      username: "new_name",
      usernameOnboarded: true,
    });
    expect(dbMocks.updateReturning).toHaveBeenCalledOnce();
  });

  it.each(["ab", "has spaces", "symbols!", "a".repeat(21)])(
    "rejects invalid username %s",
    async (username) => {
      const response = await request(makeApp())
        .patch("/users/me")
        .set("Authorization", authorization)
        .send({ username });

      expect(response.status).toBe(400);
      expect(dbMocks.updateReturning).not.toHaveBeenCalled();
    }
  );

  it("returns a conflict when another account owns the username", async () => {
    dbMocks.selectWhere.mockResolvedValue([{ id: 22 }]);

    const response = await request(makeApp())
      .patch("/users/me")
      .set("Authorization", authorization)
      .send({ username: "taken_name" });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: "That username is already taken" });
    expect(dbMocks.updateReturning).not.toHaveBeenCalled();
  });

  it("allows the current user to keep their existing username", async () => {
    dbMocks.selectWhere.mockResolvedValue([{ id: 7 }]);

    const response = await request(makeApp())
      .patch("/users/me")
      .set("Authorization", authorization)
      .send({ username: "old_name" });

    expect(response.status).toBe(200);
    expect(dbMocks.updateReturning).toHaveBeenCalledOnce();
  });

  it("requires an authenticated user", async () => {
    const response = await request(makeApp())
      .patch("/users/me")
      .send({ username: "new_name" });

    expect(response.status).toBe(401);
    expect(dbMocks.updateReturning).not.toHaveBeenCalled();
  });
});