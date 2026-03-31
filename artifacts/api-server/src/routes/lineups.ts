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
import { eq, and, inArray, desc } from "drizzle-orm";

const router: IRouter = Router();

router.post("/lineups", async (req, res): Promise<void> => {
  try {
    const { userId, slateId, picks } = req.body;

    if (!userId || !slateId || !picks || picks.length !== 3) {
      res.status(400).json({ error: "userId, slateId, and 3 picks are required" });
      return;
    }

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
      res.status(400).json({ error: "You already have a lineup for this slate" });
      return;
    }

    const gameIds = Array.from(new Set<number>(picks.map((p: { gameId: number }) => p.gameId)));
    const games = await db
      .select()
      .from(gamesTable)
      .where(inArray(gamesTable.id, gameIds));

    for (const game of games) {
      if (game.status !== "scheduled") {
        res.status(400).json({
          error: `Game ${game.id} is already ${game.status}. Picks are locked.`,
        });
        return;
      }
      if (game.tipOffAt && new Date(game.tipOffAt) <= new Date()) {
        res.status(400).json({
          error: "Picks are locked — game has already started",
        });
        return;
      }
    }

    const lineup = await db
      .insert(lineupsTable)
      .values({ userId, slateId, totalScore: "0" })
      .returning();

    const lineupId = lineup[0].id;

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

router.get("/lineups/today", async (req, res): Promise<void> => {
  try {
    const userId = parseInt(req.query.userId as string);
    if (isNaN(userId)) {
      res.status(400).json({ error: "userId is required" });
      return;
    }

    const today = new Date().toISOString().split("T")[0];

    const slates = await db
      .select()
      .from(slatesTable)
      .where(eq(slatesTable.gameDate, today));

    if (slates.length === 0) {
      res.status(404).json({ error: "No slate today" });
      return;
    }

    const slateId = slates[0].id;

    const lineups = await db
      .select()
      .from(lineupsTable)
      .where(and(eq(lineupsTable.userId, userId), eq(lineupsTable.slateId, slateId)));

    if (lineups.length === 0) {
      res.status(404).json({ error: "No lineup for today" });
      return;
    }

    const lineup = lineups[0];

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

    const pickGameIds = Array.from(new Set<number>(picks.map((p) => p.gameId)));
    const statLines = pickGameIds.length > 0
      ? await db
          .select()
          .from(playerStatLinesTable)
          .where(inArray(playerStatLinesTable.gameId, pickGameIds))
      : [];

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

router.get("/lineups/history", async (req, res): Promise<void> => {
  try {
    const userId = parseInt(req.query.userId as string);
    if (isNaN(userId)) {
      res.status(400).json({ error: "userId is required" });
      return;
    }

    const lineups = await db
      .select({
        lineupId: lineupsTable.id,
        slateId: lineupsTable.slateId,
        submittedAt: lineupsTable.submittedAt,
        totalScore: lineupsTable.totalScore,
        gameDate: slatesTable.gameDate,
      })
      .from(lineupsTable)
      .innerJoin(slatesTable, eq(lineupsTable.slateId, slatesTable.id))
      .where(eq(lineupsTable.userId, userId))
      .orderBy(desc(slatesTable.gameDate))
      .limit(30);

    if (lineups.length === 0) {
      res.json([]);
      return;
    }

    const lineupIds = lineups.map((l) => l.lineupId);

    const picks = await db
      .select({
        lineupId: lineupPicksTable.lineupId,
        playerId: lineupPicksTable.playerId,
        positionSlot: lineupPicksTable.positionSlot,
        fantasyScore: lineupPicksTable.fantasyScore,
        playerName: playersTable.name,
        playerTeam: playersTable.team,
        playerPosition: playersTable.position,
      })
      .from(lineupPicksTable)
      .innerJoin(playersTable, eq(lineupPicksTable.playerId, playersTable.id))
      .where(inArray(lineupPicksTable.lineupId, lineupIds));

    const picksByLineup = new Map<number, typeof picks>();
    for (const pick of picks) {
      const existing = picksByLineup.get(pick.lineupId) ?? [];
      existing.push(pick);
      picksByLineup.set(pick.lineupId, existing);
    }

    const history = lineups.map((lineup) => ({
      lineupId: lineup.lineupId,
      slateId: lineup.slateId,
      gameDate: lineup.gameDate,
      submittedAt: lineup.submittedAt,
      totalScore: lineup.totalScore,
      picks: (picksByLineup.get(lineup.lineupId) ?? []).map((p) => ({
        playerId: p.playerId,
        positionSlot: p.positionSlot,
        fantasyScore: p.fantasyScore,
        playerName: p.playerName,
        playerTeam: p.playerTeam,
        playerPosition: p.playerPosition,
      })),
    }));

    res.json(history);
  } catch (err) {
    req.log.error({ err }, "Failed to get lineup history");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
