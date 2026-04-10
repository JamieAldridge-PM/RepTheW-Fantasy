import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { gamesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { Request, Response, NextFunction } from "express";
import { upsertStatLines } from "../lib/upsertStatLines";
import { statIngestionService } from "../lib/statIngestion";

const router: IRouter = Router();

const ADMIN_SECRET = process.env.ADMIN_SECRET;

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!ADMIN_SECRET) {
    res.status(403).json({ error: "Admin access is not configured" });
    return;
  }
  const provided = req.headers["x-admin-secret"];
  if (!provided || provided !== ADMIN_SECRET) {
    res.status(403).json({ error: "Forbidden: invalid admin secret" });
    return;
  }
  next();
}

router.post("/admin/update-stats", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { gameId, statLines } = req.body;

    if (!gameId || !statLines || !Array.isArray(statLines)) {
      res.status(400).json({ error: "gameId and statLines are required" });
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

    if (games[0].status === "scheduled") {
      await db
        .update(gamesTable)
        .set({ status: "live" })
        .where(eq(gamesTable.id, gameId));
    }

    const { statLinesWritten, lineupsUpdated } = await upsertStatLines(gameId, statLines);

    const updatedGame = await db
      .select({ status: gamesTable.status })
      .from(gamesTable)
      .where(eq(gamesTable.id, gameId));

    const actualStatus = updatedGame[0]?.status ?? games[0].status;

    res.json({ gameId, statLinesWritten, lineupsUpdated, status: actualStatus });
  } catch (err) {
    req.log.error({ err }, "Failed to update stats");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/admin/finalize-game", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { gameId, statLines } = req.body;

    if (!gameId || !statLines || !Array.isArray(statLines)) {
      res.status(400).json({ error: "gameId and statLines are required" });
      return;
    }

    await db
      .update(gamesTable)
      .set({ status: "final" })
      .where(eq(gamesTable.id, gameId));

    const { statLinesWritten, lineupsUpdated } = await upsertStatLines(gameId, statLines);

    res.json({ gameId, statLinesWritten, lineupsUpdated });
  } catch (err) {
    req.log.error({ err }, "Failed to finalize game");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/admin/ingestion-status", requireAdmin, async (req, res): Promise<void> => {
  try {
    const status = statIngestionService.getStatus();
    res.json(status);
  } catch (err) {
    req.log.error({ err }, "Failed to get ingestion status");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
