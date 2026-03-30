import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  lineupsTable,
  lineupPicksTable,
  playersTable,
  slatesTable,
  gamesTable,
  playerStatLinesTable,
} from "@workspace/db";
import { eq, and, inArray } from "drizzle-orm";

const router: IRouter = Router();

router.post("/lineups", async (req, res) => {
  try {
    const { userId, slateId, picks } = req.body;

    if (!userId || !slateId || !picks || picks.length !== 5) {
      return res.status(400).json({ error: "userId, slateId, and 5 picks are required" });
    }

    // Check if user already has a lineup for this slate
    const existing = await db
      .select()
      .from(lineupsTable)
      .where(
        and(
          eq(lineupsTable.userId, userId),
          eq(lineupsTable.slateId, slateId)
        )
      );

    if (existing.length > 0) {
      return res.status(400).json({ error: "You already have a lineup for this slate" });
    }

    // Validate ALL picked games are not locked/live/final
    const gameIds: number[] = [...new Set(picks.map((p: { gameId: number }) => p.gameId))];
    const games = await db
      .select()
      .from(gamesTable)
      .where(inArray(gamesTable.id, gameIds));

    for (const game of games) {
      if (game.status !== "scheduled") {
        return res.status(400).json({
          error: `Game ${game.id} is already ${game.status}. Picks are locked.`,
        });
      }
      if (game.tipOffAt && new Date(game.tipOffAt) <= new Date()) {
        return res.status(400).json({
          error: "Picks are locked — game has already started",
        });
      }
    }

    // Create lineup
    const lineup = await db
      .insert(lineupsTable)
      .values({ userId, slateId, totalScore: "0" })
      .returning();

    const lineupId = lineup[0].id;

    // Insert all picks
    await db.insert(lineupPicksTable).values(
      picks.map((p: { playerId: number; gameId: number; positionSlot: string }) => ({
        lineupId,
        playerId: p.playerId,
        gameId: p.gameId,
        positionSlot: p.positionSlot,
      }))
    );

    res.status(201).json(lineup[0]);
  } catch (err) {
    req.log.error({ err }, "Failed to submit lineup");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/lineups/today", async (req, res) => {
  try {
    const userId = parseInt(req.query.userId as string);
    if (isNaN(userId)) {
      return res.status(400).json({ error: "userId is required" });
    }

    const today = new Date().toISOString().split("T")[0];

    // Find today's slate
    const slates = await db
      .select()
      .from(slatesTable)
      .where(eq(slatesTable.gameDate, today));

    if (slates.length === 0) {
      return res.status(404).json({ error: "No slate today" });
    }

    const slateId = slates[0].id;

    // Find lineup
    const lineups = await db
      .select()
      .from(lineupsTable)
      .where(and(eq(lineupsTable.userId, userId), eq(lineupsTable.slateId, slateId)));

    if (lineups.length === 0) {
      return res.status(404).json({ error: "No lineup for today" });
    }

    const lineup = lineups[0];

    // Get picks with player info
    const picks = await db
      .select({
        id: lineupPicksTable.id,
        lineupId: lineupPicksTable.lineupId,
        playerId: lineupPicksTable.playerId,
        gameId: lineupPicksTable.gameId,
        positionSlot: lineupPicksTable.positionSlot,
        fantasyScore: lineupPicksTable.fantasyScore,
        playerName: playersTable.name,
        playerTeam: playersTable.team,
        playerPosition: playersTable.position,
      })
      .from(lineupPicksTable)
      .innerJoin(playersTable, eq(lineupPicksTable.playerId, playersTable.id))
      .where(eq(lineupPicksTable.lineupId, lineup.id));

    // Get stat lines for ALL unique game IDs in this lineup
    const pickGameIds = [...new Set(picks.map((p) => p.gameId))];
    const statLines = pickGameIds.length > 0
      ? await db
          .select()
          .from(playerStatLinesTable)
          .where(inArray(playerStatLinesTable.gameId, pickGameIds))
      : [];

    // Key by (playerId, gameId) pair for accurate lookup
    const statMap = new Map(statLines.map((s) => [`${s.playerId}-${s.gameId}`, s]));

    const picksWithData = picks.map((pick) => ({
      id: pick.id,
      lineupId: pick.lineupId,
      playerId: pick.playerId,
      gameId: pick.gameId,
      positionSlot: pick.positionSlot,
      fantasyScore: pick.fantasyScore,
      player: {
        id: pick.playerId,
        name: pick.playerName,
        team: pick.playerTeam,
        position: pick.playerPosition,
        isActive: true,
      },
      statLine: statMap.get(`${pick.playerId}-${pick.gameId}`) ?? null,
    }));

    res.json({ ...lineup, picks: picksWithData });
  } catch (err) {
    req.log.error({ err }, "Failed to get today's lineup");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
