import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  gamesTable,
  playerStatLinesTable,
  lineupPicksTable,
  lineupsTable,
} from "@workspace/db";
import { eq, and } from "drizzle-orm";

const router: IRouter = Router();

function computeFantasyScore(stats: {
  pts: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
}): number {
  const { pts, reb, ast, stl, blk, tov } = stats;
  let score =
    pts * 1.0 +
    reb * 1.2 +
    ast * 1.5 +
    stl * 2.0 +
    blk * 2.0 +
    tov * -1.0;

  // Double-double bonus: any two of pts/reb/ast >= 10
  const doubleDoubles = [pts >= 10, reb >= 10, ast >= 10].filter(Boolean).length;
  if (doubleDoubles >= 2) {
    score += 3;
  }

  return Math.round(score * 100) / 100;
}

router.post("/admin/finalize-game", async (req, res) => {
  try {
    const { gameId, statLines } = req.body;

    if (!gameId || !statLines || !Array.isArray(statLines)) {
      return res.status(400).json({ error: "gameId and statLines are required" });
    }

    // Mark game as final
    await db
      .update(gamesTable)
      .set({ status: "final" })
      .where(eq(gamesTable.id, gameId));

    let statLinesWritten = 0;

    // Write stat lines and compute fantasy scores
    for (const statLine of statLines) {
      const { playerId, pts, reb, ast, stl, blk, tov } = statLine;
      const fantasyScore = computeFantasyScore({ pts, reb, ast, stl, blk, tov });

      await db
        .insert(playerStatLinesTable)
        .values({
          playerId,
          gameId,
          pts: pts ?? 0,
          reb: reb ?? 0,
          ast: ast ?? 0,
          stl: stl ?? 0,
          blk: blk ?? 0,
          tov: tov ?? 0,
          fantasyScore: fantasyScore.toString(),
        })
        .onConflictDoNothing();

      // Update lineup picks that reference this player/game
      await db
        .update(lineupPicksTable)
        .set({ fantasyScore: fantasyScore.toString() })
        .where(
          and(
            eq(lineupPicksTable.playerId, playerId),
            eq(lineupPicksTable.gameId, gameId)
          )
        );

      statLinesWritten++;
    }

    // Recompute lineup totals for lineups that have picks in this game
    const affectedPicks = await db
      .select({ lineupId: lineupPicksTable.lineupId })
      .from(lineupPicksTable)
      .where(eq(lineupPicksTable.gameId, gameId));

    const lineupIds = [...new Set(affectedPicks.map((p) => p.lineupId))];
    let lineupsUpdated = 0;

    for (const lineupId of lineupIds) {
      const picks = await db
        .select({ fantasyScore: lineupPicksTable.fantasyScore })
        .from(lineupPicksTable)
        .where(eq(lineupPicksTable.lineupId, lineupId));

      const total = picks.reduce((sum, pick) => {
        return sum + (parseFloat(pick.fantasyScore ?? "0") || 0);
      }, 0);

      await db
        .update(lineupsTable)
        .set({ totalScore: total.toString() })
        .where(eq(lineupsTable.id, lineupId));

      lineupsUpdated++;
    }

    res.json({ gameId, statLinesWritten, lineupsUpdated });
  } catch (err) {
    req.log.error({ err }, "Failed to finalize game");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
