import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { gamesTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const router: IRouter = Router();

router.get("/games/:gameId", async (req, res) => {
  try {
    const gameId = parseInt(req.params.gameId);
    if (isNaN(gameId)) {
      return res.status(400).json({ error: "Invalid game ID" });
    }

    const games = await db
      .select()
      .from(gamesTable)
      .where(eq(gamesTable.id, gameId));

    if (games.length === 0) {
      return res.status(404).json({ error: "Game not found" });
    }

    res.json(games[0]);
  } catch (err) {
    req.log.error({ err }, "Failed to get game");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/games", async (req, res) => {
  try {
    const { homeTeam, awayTeam, tipOffAt } = req.body;

    if (!homeTeam || !awayTeam || !tipOffAt) {
      return res.status(400).json({ error: "homeTeam, awayTeam, and tipOffAt are required" });
    }

    const games = await db
      .insert(gamesTable)
      .values({
        homeTeam,
        awayTeam,
        tipOffAt: new Date(tipOffAt),
        status: "scheduled",
      })
      .returning();

    res.status(201).json(games[0]);
  } catch (err) {
    req.log.error({ err }, "Failed to create game");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.put("/games/:gameId", async (req, res) => {
  try {
    const gameId = parseInt(req.params.gameId);
    if (isNaN(gameId)) {
      return res.status(400).json({ error: "Invalid game ID" });
    }

    const { homeTeam, awayTeam, tipOffAt, lockedAt, status } = req.body;
    const updates: Record<string, unknown> = {};

    if (homeTeam !== undefined) updates.homeTeam = homeTeam;
    if (awayTeam !== undefined) updates.awayTeam = awayTeam;
    if (tipOffAt !== undefined) updates.tipOffAt = new Date(tipOffAt);
    if (lockedAt !== undefined) updates.lockedAt = lockedAt ? new Date(lockedAt) : null;
    if (status !== undefined) {
      if (!["scheduled", "live", "final"].includes(status)) {
        return res.status(400).json({ error: "status must be scheduled, live, or final" });
      }
      updates.status = status;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: "No fields to update" });
    }

    const updated = await db
      .update(gamesTable)
      .set(updates)
      .where(eq(gamesTable.id, gameId))
      .returning();

    if (updated.length === 0) {
      return res.status(404).json({ error: "Game not found" });
    }

    res.json(updated[0]);
  } catch (err) {
    req.log.error({ err }, "Failed to update game");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.delete("/games/:gameId", async (req, res) => {
  try {
    const gameId = parseInt(req.params.gameId);
    if (isNaN(gameId)) {
      return res.status(400).json({ error: "Invalid game ID" });
    }

    const deleted = await db
      .delete(gamesTable)
      .where(eq(gamesTable.id, gameId))
      .returning();

    if (deleted.length === 0) {
      return res.status(404).json({ error: "Game not found" });
    }

    res.status(204).send();
  } catch (err) {
    req.log.error({ err }, "Failed to delete game");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
