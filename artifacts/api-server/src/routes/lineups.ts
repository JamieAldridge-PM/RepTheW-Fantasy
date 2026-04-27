import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  lineupsTable,
  lineupPicksTable,
  playersTable,
  slatesTable,
  gamesTable,
  playerStatLinesTable,
  playerTierAssignmentsTable,
} from "@workspace/db";
import { eq, and, inArray, desc, lte, or, isNull } from "drizzle-orm";

const router: IRouter = Router();

// Slot rules: slot name → allowed positions and tiers
const SLOT_RULES: Record<string, { positions: string[] | null; tiers: number[] }> = {
  guard: { positions: ["G"], tiers: [1, 2] },
  post: { positions: ["F", "C"], tiers: [1, 2] },
  flex: { positions: null, tiers: [3, 4] },
};

router.post("/lineups", async (req, res): Promise<void> => {
  try {
    const { userId, slateId, picks } = req.body;

    if (!userId || !slateId || !picks || picks.length !== 3) {
      res.status(400).json({ error: "userId, slateId, and 3 picks are required" });
      return;
    }

    const slotNames = ["guard", "post", "flex"];
    for (const pick of picks) {
      if (!slotNames.includes(pick.positionSlot)) {
        res.status(400).json({
          error: `Invalid positionSlot "${pick.positionSlot}". Must be one of: guard, post, flex`,
        });
        return;
      }
    }

    // Enforce exactly one of each slot (guard, post, flex)
    const slotCounts = picks.reduce((acc: Record<string, number>, p: { positionSlot: string }) => {
      acc[p.positionSlot] = (acc[p.positionSlot] ?? 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    for (const slot of slotNames) {
      if (slotCounts[slot] !== 1) {
        res.status(400).json({
          error: `Lineup must have exactly one pick for each slot (guard, post, flex). Got ${slotCounts[slot] ?? 0} for "${slot}".`,
        });
        return;
      }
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

    // Verify slateId exists and all submitted gameIds belong to it
    const slates = await db
      .select()
      .from(slatesTable)
      .where(eq(slatesTable.id, slateId));
    if (slates.length === 0) {
      res.status(400).json({ error: `Slate ${slateId} not found.` });
      return;
    }
    const slateGameIds = new Set<number>((slates[0].gameIds ?? []) as number[]);
    for (const pick of picks) {
      if (!slateGameIds.has(pick.gameId)) {
        res.status(400).json({
          error: `Game ${pick.gameId} is not part of slate ${slateId}.`,
        });
        return;
      }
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

    // Reject duplicate players
    const playerIdSet = new Set<number>(picks.map((p: { playerId: number }) => p.playerId));
    if (playerIdSet.size !== picks.length) {
      res.status(400).json({ error: "Each pick must use a different player." });
      return;
    }

    // Validate tier/slot rules for each pick
    // Use slate.gameDate as the reference date so tier assignments are correct for the
    // actual game day (guards against timezone edge cases and future-slate submissions)
    const slateDate = slates[0].gameDate;
    const playerIds = picks.map((p: { playerId: number }) => p.playerId);

    // Build game→teams map for player-game consistency check
    const gameTeamsMap = new Map<number, Set<string>>(
      games.map((g) => [g.id, new Set([g.homeTeam, g.awayTeam])])
    );

    const playerRows = await db
      .select({
        id: playersTable.id,
        position: playersTable.position,
        team: playersTable.team,
        tier: playerTierAssignmentsTable.tier,
      })
      .from(playersTable)
      .leftJoin(
        playerTierAssignmentsTable,
        and(
          eq(playerTierAssignmentsTable.playerId, playersTable.id),
          lte(playerTierAssignmentsTable.validFrom, slateDate),
          or(
            isNull(playerTierAssignmentsTable.validTo),
            lte(slateDate, playerTierAssignmentsTable.validTo!)
          )
        )
      )
      .where(inArray(playersTable.id, playerIds));

    const playerMap = new Map(playerRows.map((p) => [p.id, p]));

    for (const pick of picks) {
      const player = playerMap.get(pick.playerId);
      if (!player) {
        res.status(400).json({ error: `Player ${pick.playerId} not found` });
        return;
      }

      // Verify player's team actually plays in the submitted game
      const gameTeams = gameTeamsMap.get(pick.gameId);
      if (!gameTeams || !gameTeams.has(player.team)) {
        res.status(400).json({
          error: `Player ${pick.playerId} (${player.team}) is not in game ${pick.gameId}.`,
        });
        return;
      }

      const rule = SLOT_RULES[pick.positionSlot];
      if (!rule) {
        res.status(400).json({ error: `Unknown slot: ${pick.positionSlot}` });
        return;
      }

      // Players with no active tier assignment are treated as T4 (Value/flex-eligible only)
      const playerTier = player.tier ?? 4;

      if (!rule.tiers.includes(playerTier)) {
        const tierLabel = pick.positionSlot === "flex"
          ? "Starter (T3) or Value (T4)"
          : "Elite (T1) or Star (T2)";
        res.status(400).json({
          error: `${pick.positionSlot} slot requires a ${tierLabel} player. ${player.position} player is Tier ${playerTier}.`,
        });
        return;
      }

      if (rule.positions && !rule.positions.includes(player.position)) {
        const posLabel = pick.positionSlot === "guard" ? "Guard (G)" : "Forward (F) or Center (C)";
        res.status(400).json({
          error: `${pick.positionSlot} slot requires a ${posLabel} player.`,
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
