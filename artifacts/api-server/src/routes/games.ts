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

export default router;
