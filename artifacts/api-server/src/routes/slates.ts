import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { slatesTable, gamesTable } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";

const router: IRouter = Router();

router.get("/slates/today", async (req, res) => {
  try {
    const today = new Date().toISOString().split("T")[0];

    const slates = await db
      .select()
      .from(slatesTable)
      .where(eq(slatesTable.gameDate, today));

    if (slates.length === 0) {
      return res.status(404).json({ error: "No slate for today" });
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

router.get("/slates/:slateId", async (req, res) => {
  try {
    const slateId = parseInt(req.params.slateId);
    if (isNaN(slateId)) {
      return res.status(400).json({ error: "Invalid slate ID" });
    }

    const slates = await db
      .select()
      .from(slatesTable)
      .where(eq(slatesTable.id, slateId));

    if (slates.length === 0) {
      return res.status(404).json({ error: "Slate not found" });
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

export default router;
