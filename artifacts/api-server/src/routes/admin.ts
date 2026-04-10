import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  gamesTable,
  playerStatLinesTable,
  lineupPicksTable,
  lineupsTable,
  scoreEventsTable,
} from "@workspace/db";
import { eq, and } from "drizzle-orm";
import type { Request, Response, NextFunction } from "express";
import { scoreStatLine } from "../lib/scoring";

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
  oreb?: number;
  fga?: number;
  fta?: number;
  q1Pts?: number;
  q2Pts?: number;
  q3Pts?: number;
  q4Pts?: number;
  clutchPts?: number;
  clutchReb?: number;
  clutchAst?: number;
  clutchStl?: number;
  clutchBlk?: number;
  clutchTov?: number;
};

async function upsertStatLines(gameId: number, statLines: StatLineInput[]) {
  let statLinesWritten = 0;

  for (const statLine of statLines) {
    const {
      playerId,
      pts = 0,
      reb = 0,
      ast = 0,
      stl = 0,
      blk = 0,
      tov = 0,
      oreb = 0,
      fga = 0,
      fta = 0,
      q1Pts = 0,
      q2Pts = 0,
      q3Pts = 0,
      q4Pts = 0,
      clutchPts = 0,
      clutchReb = 0,
      clutchAst = 0,
      clutchStl = 0,
      clutchBlk = 0,
      clutchTov = 0,
    } = statLine;

    const fullStats = {
      pts,
      reb,
      ast,
      stl,
      blk,
      tov,
      oreb,
      fga,
      fta,
      q1Pts,
      q2Pts,
      q3Pts,
      q4Pts,
      clutchPts,
      clutchReb,
      clutchAst,
      clutchStl,
      clutchBlk,
      clutchTov,
    };

    const { events, fantasyScore } = scoreStatLine(fullStats);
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

    let statLineId: number;

    if (existing.length > 0) {
      statLineId = existing[0].id;
      await db
        .update(playerStatLinesTable)
        .set({ ...fullStats, fantasyScore: fantasyScoreStr })
        .where(eq(playerStatLinesTable.id, statLineId));

      // Remove old score events before re-inserting
      await db
        .delete(scoreEventsTable)
        .where(eq(scoreEventsTable.playerStatLineId, statLineId));
    } else {
      const inserted = await db
        .insert(playerStatLinesTable)
        .values({
          playerId,
          gameId,
          ...fullStats,
          fantasyScore: fantasyScoreStr,
        })
        .returning({ id: playerStatLinesTable.id });
      statLineId = inserted[0].id;
    }

    // Bulk-insert score events
    if (events.length > 0) {
      await db.insert(scoreEventsTable).values(
        events.map((e) => ({
          playerStatLineId: statLineId,
          category: e.category,
          eventType: e.eventType,
          points: e.points.toString(),
          description: e.description,
        }))
      );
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
