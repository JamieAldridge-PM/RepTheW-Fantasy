import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { playersTable } from "@workspace/db";
import { eq } from "drizzle-orm";

const router: IRouter = Router();

router.get("/players", async (req, res) => {
  try {
    const { position, team } = req.query;

    const players = await db
      .select()
      .from(playersTable)
      .where(eq(playersTable.isActive, true));

    let filtered = players;
    if (position && typeof position === "string") {
      filtered = filtered.filter((p) => p.position === position);
    }
    if (team && typeof team === "string") {
      filtered = filtered.filter((p) => p.team === team);
    }

    const sorted = filtered.sort((a, b) => {
      const order = ["G", "F", "C"];
      return order.indexOf(a.position) - order.indexOf(b.position);
    });

    res.json(sorted);
  } catch (err) {
    req.log.error({ err }, "Failed to get players");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
