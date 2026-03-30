import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { slatesTable, gamesTable } from "@workspace/db";
import { eq, inArray, and, gte, lte } from "drizzle-orm";

const router: IRouter = Router();

router.get("/slates", async (req, res): Promise<void> => {
  try {
    const { from, to } = req.query as { from?: string; to?: string };

    const conditions = [];

    if (from) conditions.push(gte(slatesTable.gameDate, from));
    if (to) conditions.push(lte(slatesTable.gameDate, to));

    const slates = conditions.length > 0
      ? await db.select().from(slatesTable).where(and(...conditions))
      : await db.select().from(slatesTable);

    const results = await Promise.all(
      slates.map(async (slate) => {
        const gameIds = (slate.gameIds as number[]) || [];
        const games = gameIds.length > 0
          ? await db.select().from(gamesTable).where(inArray(gamesTable.id, gameIds))
          : [];
        return { ...slate, games };
      })
    );

    res.json(results);
  } catch (err) {
    req.log.error({ err }, "Failed to get slates");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/slates/today", async (req, res): Promise<void> => {
  try {
    const today = new Date().toISOString().split("T")[0];

    const slates = await db
      .select()
      .from(slatesTable)
      .where(eq(slatesTable.gameDate, today));

    if (slates.length === 0) {
      res.status(404).json({ error: "No slate for today" });
      return;
    }

    const slate = slates[0];
    const gameIds = (slate.gameIds as number[]) || [];

    const games =
      gameIds.length > 0
        ? await db
            .select()
            .from(gamesTable)
            .where(inArray(gamesTable.id, gameIds))
        : [];

    res.json({ ...slate, games });
  } catch (err) {
    req.log.error({ err }, "Failed to get today's slate");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/slates/:slateId", async (req, res): Promise<void> => {
  try {
    const slateId = parseInt(req.params.slateId);
    if (isNaN(slateId)) {
      res.status(400).json({ error: "Invalid slate ID" });
      return;
    }

    const slates = await db
      .select()
      .from(slatesTable)
      .where(eq(slatesTable.id, slateId));

    if (slates.length === 0) {
      res.status(404).json({ error: "Slate not found" });
      return;
    }

    const slate = slates[0];
    const gameIds = (slate.gameIds as number[]) || [];

    const games =
      gameIds.length > 0
        ? await db
            .select()
            .from(gamesTable)
            .where(inArray(gamesTable.id, gameIds))
        : [];

    res.json({ ...slate, games });
  } catch (err) {
    req.log.error({ err }, "Failed to get slate");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/slates", async (req, res): Promise<void> => {
  try {
    const { gameDate, gameIds } = req.body;

    if (!gameDate || !gameIds || !Array.isArray(gameIds)) {
      res.status(400).json({ error: "gameDate and gameIds[] are required" });
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(gameDate)) {
      res.status(400).json({ error: "gameDate must be in YYYY-MM-DD format" });
      return;
    }

    const slates = await db
      .insert(slatesTable)
      .values({ gameDate, gameIds })
      .returning();

    const games =
      gameIds.length > 0
        ? await db.select().from(gamesTable).where(inArray(gamesTable.id, gameIds))
        : [];

    res.status(201).json({ ...slates[0], games });
  } catch (err) {
    req.log.error({ err }, "Failed to create slate");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.put("/slates/:slateId", async (req, res): Promise<void> => {
  try {
    const slateId = parseInt(req.params.slateId);
    if (isNaN(slateId)) {
      res.status(400).json({ error: "Invalid slate ID" });
      return;
    }

    const { gameDate, gameIds } = req.body;
    const updates: Record<string, unknown> = {};

    if (gameDate !== undefined) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(gameDate)) {
        res.status(400).json({ error: "gameDate must be in YYYY-MM-DD format" });
        return;
      }
      updates.gameDate = gameDate;
    }
    if (gameIds !== undefined) {
      if (!Array.isArray(gameIds)) {
        res.status(400).json({ error: "gameIds must be an array" });
        return;
      }
      updates.gameIds = gameIds;
    }

    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: "No fields to update" });
      return;
    }

    const updated = await db
      .update(slatesTable)
      .set(updates)
      .where(eq(slatesTable.id, slateId))
      .returning();

    if (updated.length === 0) {
      res.status(404).json({ error: "Slate not found" });
      return;
    }

    const updatedGameIds = (updated[0].gameIds as number[]) || [];
    const games =
      updatedGameIds.length > 0
        ? await db.select().from(gamesTable).where(inArray(gamesTable.id, updatedGameIds))
        : [];

    res.json({ ...updated[0], games });
  } catch (err) {
    req.log.error({ err }, "Failed to update slate");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.delete("/slates/:slateId", async (req, res): Promise<void> => {
  try {
    const slateId = parseInt(req.params.slateId);
    if (isNaN(slateId)) {
      res.status(400).json({ error: "Invalid slate ID" });
      return;
    }

    const deleted = await db
      .delete(slatesTable)
      .where(eq(slatesTable.id, slateId))
      .returning();

    if (deleted.length === 0) {
      res.status(404).json({ error: "Slate not found" });
      return;
    }

    res.status(204).send();
  } catch (err) {
    req.log.error({ err }, "Failed to delete slate");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
