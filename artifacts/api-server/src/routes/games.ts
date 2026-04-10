import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { gamesTable } from "@workspace/db";
import { eq, and, gte, lte } from "drizzle-orm";

const router: IRouter = Router();

router.get("/games", async (req, res): Promise<void> => {
  try {
    const { date, status } = req.query as { date?: string; status?: string };

    const conditions = [];

    if (date) {
      const start = new Date(`${date}T00:00:00Z`);
      const end = new Date(`${date}T23:59:59Z`);
      conditions.push(gte(gamesTable.tipOffAt, start));
      conditions.push(lte(gamesTable.tipOffAt, end));
    }

    if (status) {
      if (!["scheduled", "live", "final"].includes(status)) {
        res.status(400).json({ error: "status must be scheduled, live, or final" });
        return;
      }
      conditions.push(eq(gamesTable.status, status as "scheduled" | "live" | "final"));
    }

    const games = conditions.length > 0
      ? await db.select().from(gamesTable).where(and(...conditions))
      : await db.select().from(gamesTable);

    res.json(games);
  } catch (err) {
    req.log.error({ err }, "Failed to get games");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/games/:gameId/status", async (req, res): Promise<void> => {
  try {
    const gameId = parseInt(req.params.gameId);
    if (isNaN(gameId)) {
      res.status(400).json({ error: "Invalid game ID" });
      return;
    }

    const games = await db
      .select({
        id: gamesTable.id,
        homeTeam: gamesTable.homeTeam,
        awayTeam: gamesTable.awayTeam,
        status: gamesTable.status,
        tipOffAt: gamesTable.tipOffAt,
      })
      .from(gamesTable)
      .where(eq(gamesTable.id, gameId));

    if (games.length === 0) {
      res.status(404).json({ error: "Game not found" });
      return;
    }

    res.json(games[0]);
  } catch (err) {
    req.log.error({ err }, "Failed to get game status");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/games/:gameId", async (req, res): Promise<void> => {
  try {
    const gameId = parseInt(req.params.gameId);
    if (isNaN(gameId)) {
      res.status(400).json({ error: "Invalid game ID" });
      return;
    }

    const games = await db
      .select()
      .from(gamesTable)
      .where(eq(gamesTable.id, gameId));

    if (games.length === 0) {
      res.status(404).json({ error: "Game not found" });
      return;
    }

    res.json(games[0]);
  } catch (err) {
    req.log.error({ err }, "Failed to get game");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/games", async (req, res): Promise<void> => {
  try {
    const { homeTeam, awayTeam, tipOffAt, externalId } = req.body;

    if (!homeTeam || !awayTeam || !tipOffAt) {
      res.status(400).json({ error: "homeTeam, awayTeam, and tipOffAt are required" });
      return;
    }

    const games = await db
      .insert(gamesTable)
      .values({
        homeTeam,
        awayTeam,
        tipOffAt: new Date(tipOffAt),
        status: "scheduled",
        externalId: externalId ?? null,
      })
      .returning();

    res.status(201).json(games[0]);
  } catch (err) {
    req.log.error({ err }, "Failed to create game");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.put("/games/:gameId", async (req, res): Promise<void> => {
  try {
    const gameId = parseInt(req.params.gameId);
    if (isNaN(gameId)) {
      res.status(400).json({ error: "Invalid game ID" });
      return;
    }

    const { homeTeam, awayTeam, tipOffAt, lockedAt, status, externalId } = req.body;
    const updates: Record<string, unknown> = {};

    if (homeTeam !== undefined) updates.homeTeam = homeTeam;
    if (awayTeam !== undefined) updates.awayTeam = awayTeam;
    if (tipOffAt !== undefined) updates.tipOffAt = new Date(tipOffAt);
    if (lockedAt !== undefined) updates.lockedAt = lockedAt ? new Date(lockedAt) : null;
    if (externalId !== undefined) updates.externalId = externalId ?? null;
    if (status !== undefined) {
      if (!["scheduled", "live", "final"].includes(status)) {
        res.status(400).json({ error: "status must be scheduled, live, or final" });
        return;
      }
      updates.status = status;
    }

    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: "No fields to update" });
      return;
    }

    const updated = await db
      .update(gamesTable)
      .set(updates)
      .where(eq(gamesTable.id, gameId))
      .returning();

    if (updated.length === 0) {
      res.status(404).json({ error: "Game not found" });
      return;
    }

    res.json(updated[0]);
  } catch (err) {
    req.log.error({ err }, "Failed to update game");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.delete("/games/:gameId", async (req, res): Promise<void> => {
  try {
    const gameId = parseInt(req.params.gameId);
    if (isNaN(gameId)) {
      res.status(400).json({ error: "Invalid game ID" });
      return;
    }

    const deleted = await db
      .delete(gamesTable)
      .where(eq(gamesTable.id, gameId))
      .returning();

    if (deleted.length === 0) {
      res.status(404).json({ error: "Game not found" });
      return;
    }

    res.status(204).send();
  } catch (err) {
    req.log.error({ err }, "Failed to delete game");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
