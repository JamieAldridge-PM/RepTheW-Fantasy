import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  gamesTable,
  playerStatLinesTable,
  lineupPicksTable,
  lineupsTable,
} from "@workspace/db";
import { eq, and } from "drizzle-orm";
import type { Request, Response, NextFunction } from "express";
import { computeFantasyScore } from "../lib/scoring";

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

type StatLineInput = {
  playerId: number;
  pts?: number;
  reb?: number;
  ast?: number;
  stl?: number;
  blk?: number;
  tov?: number;
};

async function upsertStatLines(gameId: number, statLines: StatLineInput[]) {
  let statLinesWritten = 0;

  for (const statLine of statLines) {
    const { playerId, pts, reb, ast, stl, blk, tov } = statLine;
    const stats = {
      pts: pts ?? 0,
      reb: reb ?? 0,
      ast: ast ?? 0,
      stl: stl ?? 0,
      blk: blk ?? 0,
      tov: tov ?? 0,
    };
    const fantasyScore = computeFantasyScore(stats);
    const fantasyScoreStr = fantasyScore.toString();

    const existing = await db
      .select({ id: playerStatLinesTable.id })
      .from(playerStatLinesTable)
      .where(
        and(
          eq(playerStatLinesTable.playerId, playerId),
          eq(playerStatLinesTable.gameId, gameId)
        )
      );

    if (existing.length > 0) {
      await db
        .update(playerStatLinesTable)
        .set({ ...stats, fantasyScore: fantasyScoreStr })
        .where(eq(playerStatLinesTable.id, existing[0].id));
    } else {
      await db.insert(playerStatLinesTable).values({
        playerId,
        gameId,
        ...stats,
        fantasyScore: fantasyScoreStr,
      });
    }

    await db
      .update(lineupPicksTable)
      .set({ fantasyScore: fantasyScoreStr })
      .where(
        and(
          eq(lineupPicksTable.playerId, playerId),
          eq(lineupPicksTable.gameId, gameId)
        )
      );

    statLinesWritten++;
  }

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

  return { statLinesWritten, lineupsUpdated };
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

export default router;
