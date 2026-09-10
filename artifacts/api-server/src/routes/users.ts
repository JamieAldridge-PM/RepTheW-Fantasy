import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { usersTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { requireAuth } from "../lib/auth.js";

const router: IRouter = Router();

router.post("/users", async (req, res): Promise<void> => {
  try {
    const { username, email, favoriteTeams } = req.body as {
      username?: string;
      email?: string;
      favoriteTeams?: string[];
    };

    if (!username || !email) {
      res.status(400).json({ error: "username and email are required" });
      return;
    }

    const existing = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, email));

    if (existing.length > 0) {
      res.json(existing[0]);
      return;
    }

    const inserted = await db
      .insert(usersTable)
      .values({ username, email, favoriteTeams: favoriteTeams || [] })
      .returning();

    res.json(inserted[0]);
  } catch (err) {
    req.log.error({ err }, "Failed to create user");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/users/me", requireAuth, async (req, res): Promise<void> => {
  try {
    const users = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, req.user!.userId));

    if (users.length === 0) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    res.json(users[0]);
  } catch (err) {
    req.log.error({ err }, "Failed to get current user");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.patch("/users/me", requireAuth, async (req, res): Promise<void> => {
  const rawUsername = (req.body as { username?: unknown }).username;
  if (typeof rawUsername !== "string") {
    res.status(400).json({ error: "username is required" });
    return;
  }

  const username = rawUsername.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    res.status(400).json({
      error: "Username must be 3–20 characters using lowercase letters, numbers, or underscores",
    });
    return;
  }

  try {
    const existing = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(sql`lower(${usersTable.username}) = ${username}`);

    if (existing.some((candidate) => candidate.id !== req.user!.userId)) {
      res.status(409).json({ error: "That username is already taken" });
      return;
    }

    const updated = await db
      .update(usersTable)
      .set({ username, usernameOnboarded: true })
      .where(eq(usersTable.id, req.user!.userId))
      .returning();

    if (updated.length === 0) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    res.json(updated[0]);
  } catch (err) {
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      err.code === "23505"
    ) {
      res.status(409).json({ error: "That username is already taken" });
      return;
    }
    req.log.error({ err }, "Failed to update username");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.patch("/users/me/global-opt-in", requireAuth, async (req, res): Promise<void> => {
  try {
    const { optIn } = req.body as { optIn?: boolean };

    if (typeof optIn !== "boolean") {
      res.status(400).json({ error: "optIn (boolean) is required" });
      return;
    }

    const updated = await db
      .update(usersTable)
      .set({ globalOptIn: optIn })
      .where(eq(usersTable.id, req.user!.userId))
      .returning();

    if (updated.length === 0) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    res.json(updated[0]);
  } catch (err) {
    req.log.error({ err }, "Failed to update global opt-in");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/users/me/team", requireAuth, async (req, res): Promise<void> => {
  try {
    const { favoriteTeam } = req.body as { favoriteTeam?: string };

    if (!favoriteTeam) {
      res.status(400).json({ error: "favoriteTeam is required" });
      return;
    }

    const updated = await db
      .update(usersTable)
      .set({ favoriteTeam })
      .where(eq(usersTable.id, req.user!.userId))
      .returning();

    if (updated.length === 0) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    res.json(updated[0]);
  } catch (err) {
    req.log.error({ err }, "Failed to update favorite team");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/users/:userId", async (req, res): Promise<void> => {
  try {
    const userId = parseInt(req.params.userId);
    if (isNaN(userId)) {
      res.status(400).json({ error: "Invalid user ID" });
      return;
    }

    const users = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, userId));

    if (users.length === 0) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    res.json(users[0]);
  } catch (err) {
    req.log.error({ err }, "Failed to get user");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
