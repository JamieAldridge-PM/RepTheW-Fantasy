import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  lineupsTable,
  lineupPicksTable,
  playersTable,
  slatesTable,
  gamesTable,
  playerStatLinesTable,
  leagueMembersTable,
  usersTable,
} from "@workspace/db";
import { eq, and, inArray, ne, avg } from "drizzle-orm";
import { computeFantasyScore } from "../lib/scoring";

const router: IRouter = Router();

const POSITION_SLOT_ORDER = ["G1", "G2", "F1", "F2", "C"];

function getToday(): string {
  return new Date().toISOString().split("T")[0];
}

async function getTodaySlateId(): Promise<number | null> {
  const today = getToday();
  const slates = await db
    .select()
    .from(slatesTable)
    .where(eq(slatesTable.gameDate, today));
  return slates.length > 0 ? slates[0].id : null;
}

async function getSeasonAveragesForPlayers(playerIds: number[]): Promise<Map<number, number>> {
  if (playerIds.length === 0) return new Map();

  const rows = await db
    .select({
      playerId: playerStatLinesTable.playerId,
      avgPts: avg(playerStatLinesTable.pts),
      avgReb: avg(playerStatLinesTable.reb),
      avgAst: avg(playerStatLinesTable.ast),
      avgStl: avg(playerStatLinesTable.stl),
      avgBlk: avg(playerStatLinesTable.blk),
      avgTov: avg(playerStatLinesTable.tov),
    })
    .from(playerStatLinesTable)
    .where(inArray(playerStatLinesTable.playerId, playerIds))
    .groupBy(playerStatLinesTable.playerId);

  const result = new Map<number, number>();
  for (const row of rows) {
    const avgScore = computeFantasyScore({
      pts: Math.round(Number(row.avgPts ?? 0)),
      reb: Math.round(Number(row.avgReb ?? 0)),
      ast: Math.round(Number(row.avgAst ?? 0)),
      stl: Math.round(Number(row.avgStl ?? 0)),
      blk: Math.round(Number(row.avgBlk ?? 0)),
      tov: Math.round(Number(row.avgTov ?? 0)),
    });
    result.set(row.playerId, avgScore);
  }
  return result;
}

const FALLBACK_AVG = 20.0;

async function getLineupWithLiveScores(userId: number, slateId: number) {
  const lineups = await db
    .select()
    .from(lineupsTable)
    .where(and(eq(lineupsTable.userId, userId), eq(lineupsTable.slateId, slateId)));

  if (lineups.length === 0) return null;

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
      playerIsActive: playersTable.isActive,
    })
    .from(lineupPicksTable)
    .innerJoin(playersTable, eq(lineupPicksTable.playerId, playersTable.id))
    .where(eq(lineupPicksTable.lineupId, lineup.id))
    .orderBy(lineupPicksTable.positionSlot);

  const pickGameIds = Array.from(new Set<number>(picks.map((p) => p.gameId)));
  const statLines =
    pickGameIds.length > 0
      ? await db
          .select()
          .from(playerStatLinesTable)
          .where(inArray(playerStatLinesTable.gameId, pickGameIds))
      : [];

  const statMap = new Map(statLines.map((s) => [`${s.playerId}-${s.gameId}`, s]));

  const picksWithData = picks.map((pick) => {
    const statLine = statMap.get(`${pick.playerId}-${pick.gameId}`) ?? null;
    let liveScore: number | null = null;
    if (statLine) {
      liveScore = computeFantasyScore(statLine);
    }
    return {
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
        isActive: pick.playerIsActive,
      },
      statLine,
      liveScore,
    };
  });

  picksWithData.sort((a, b) => {
    const ai = POSITION_SLOT_ORDER.indexOf(a.positionSlot);
    const bi = POSITION_SLOT_ORDER.indexOf(b.positionSlot);
    if (ai !== -1 && bi !== -1) return ai - bi;
    if (ai !== -1) return -1;
    if (bi !== -1) return 1;
    return a.positionSlot.localeCompare(b.positionSlot);
  });

  const totalScore = picksWithData.reduce((sum, p) => {
    if (p.liveScore !== null) return sum + p.liveScore;
    if (p.fantasyScore !== null && p.fantasyScore !== undefined) {
      return sum + parseFloat(p.fantasyScore);
    }
    return sum;
  }, 0);

  return { lineup, picks: picksWithData, totalScore };
}

async function computeExpectedFinalScore(
  picks: Array<{
    playerId: number;
    gameId: number;
    liveScore: number | null;
    fantasyScore: string | null;
    statLine: unknown;
  }>,
  seasonAvgMap: Map<number, number>,
  gameStatusMap: Map<number, "scheduled" | "live" | "final">
): Promise<number> {
  let expected = 0;
  for (const pick of picks) {
    const gameStatus = gameStatusMap.get(pick.gameId) ?? "scheduled";
    const playerAvg = seasonAvgMap.get(pick.playerId) ?? FALLBACK_AVG;

    if (gameStatus === "final") {
      expected += pick.liveScore ?? (pick.fantasyScore !== null ? parseFloat(pick.fantasyScore ?? "0") : 0);
    } else if (gameStatus === "live") {
      const current = pick.liveScore ?? 0;
      const REMAINING_FRACTION = 0.5;
      const projectedRemaining = playerAvg * REMAINING_FRACTION;
      expected += current + projectedRemaining;
    } else {
      expected += playerAvg;
    }
  }
  return expected;
}

function computeWinProbability(
  myExpected: number,
  opponentExpected: number
): { myWinPct: number; opponentWinPct: number } {
  const diff = myExpected - opponentExpected;
  const SIGMA = 15;
  const z = diff / SIGMA;
  const logistic = 1 / (1 + Math.exp(-z * 1.7));
  const myWinPct = Math.round(logistic * 100);
  const opponentWinPct = 100 - myWinPct;
  return { myWinPct, opponentWinPct };
}

router.get("/live/opponents", async (req, res): Promise<void> => {
  try {
    const userId = parseInt(req.query.userId as string);
    if (isNaN(userId)) {
      res.status(400).json({ error: "userId is required" });
      return;
    }

    const slateId = await getTodaySlateId();
    if (!slateId) {
      res.json([]);
      return;
    }

    const memberships = await db
      .select({ leagueId: leagueMembersTable.leagueId })
      .from(leagueMembersTable)
      .where(eq(leagueMembersTable.userId, userId));

    if (memberships.length === 0) {
      res.json([]);
      return;
    }

    const leagueIds = memberships.map((m) => m.leagueId);

    const allMembers = await db
      .select({
        userId: leagueMembersTable.userId,
        leagueId: leagueMembersTable.leagueId,
        username: usersTable.username,
      })
      .from(leagueMembersTable)
      .innerJoin(usersTable, eq(leagueMembersTable.userId, usersTable.id))
      .where(
        and(
          inArray(leagueMembersTable.leagueId, leagueIds),
          ne(leagueMembersTable.userId, userId)
        )
      );

    if (allMembers.length === 0) {
      res.json([]);
      return;
    }

    const memberUserIds = Array.from(new Set(allMembers.map((m) => m.userId)));

    const lineups = await db
      .select({
        userId: lineupsTable.userId,
        totalScore: lineupsTable.totalScore,
      })
      .from(lineupsTable)
      .where(
        and(
          eq(lineupsTable.slateId, slateId),
          inArray(lineupsTable.userId, memberUserIds)
        )
      );

    const lineupMap = new Map(lineups.map((l) => [l.userId, l]));
    const opponentsWithLineups = new Set(lineups.map((l) => l.userId));

    const seenUserIds = new Set<number>();
    const opponents = allMembers
      .filter((m) => {
        if (seenUserIds.has(m.userId)) return false;
        seenUserIds.add(m.userId);
        return opponentsWithLineups.has(m.userId);
      })
      .map((m) => ({
        userId: m.userId,
        username: m.username,
        leagueId: m.leagueId,
        currentScore: parseFloat(lineupMap.get(m.userId)?.totalScore ?? "0"),
      }))
      .sort((a, b) => b.currentScore - a.currentScore);

    res.json(opponents);
  } catch (err) {
    req.log.error({ err }, "Failed to get live opponents");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/live/matchup", async (req, res): Promise<void> => {
  try {
    const userId = parseInt(req.query.userId as string);
    const opponentId = parseInt(req.query.opponentId as string);

    if (isNaN(userId) || isNaN(opponentId)) {
      res.status(400).json({ error: "userId and opponentId are required" });
      return;
    }

    const slateId = await getTodaySlateId();
    if (!slateId) {
      res.status(404).json({ error: "No slate today" });
      return;
    }

    const userLeagues = await db
      .select({ leagueId: leagueMembersTable.leagueId })
      .from(leagueMembersTable)
      .where(eq(leagueMembersTable.userId, userId));

    if (userLeagues.length === 0) {
      res.status(403).json({ error: "You are not in any league" });
      return;
    }

    const userLeagueIds = userLeagues.map((l) => l.leagueId);
    const sharedMembership = await db
      .select({ id: leagueMembersTable.id })
      .from(leagueMembersTable)
      .where(
        and(
          inArray(leagueMembersTable.leagueId, userLeagueIds),
          eq(leagueMembersTable.userId, opponentId)
        )
      );

    if (sharedMembership.length === 0) {
      res.status(403).json({ error: "Not in a shared league with this opponent" });
      return;
    }

    const slate = await db
      .select()
      .from(slatesTable)
      .where(eq(slatesTable.id, slateId));

    const gameIds = (slate[0]?.gameIds ?? []) as number[];
    let locked = false;
    const gameStatusMap = new Map<number, "scheduled" | "live" | "final">();

    if (gameIds.length > 0) {
      const slateGames = await db
        .select({ id: gamesTable.id, status: gamesTable.status, tipOffAt: gamesTable.tipOffAt })
        .from(gamesTable)
        .where(inArray(gamesTable.id, gameIds));
      const now = new Date();
      for (const g of slateGames) {
        const status = g.status as "scheduled" | "live" | "final";
        gameStatusMap.set(g.id, status);
        if (status !== "scheduled" || (g.tipOffAt && new Date(g.tipOffAt) <= now)) {
          locked = true;
        }
      }
    }

    const [myData, opponentData] = await Promise.all([
      getLineupWithLiveScores(userId, slateId),
      getLineupWithLiveScores(opponentId, slateId),
    ]);

    const allPickGameIds = Array.from(
      new Set([
        ...(myData?.picks.map((p) => p.gameId) ?? []),
        ...(opponentData?.picks.map((p) => p.gameId) ?? []),
      ])
    );

    if (allPickGameIds.length > 0 && allPickGameIds.some((id) => !gameStatusMap.has(id))) {
      const extraGames = await db
        .select({ id: gamesTable.id, status: gamesTable.status })
        .from(gamesTable)
        .where(inArray(gamesTable.id, allPickGameIds.filter((id) => !gameStatusMap.has(id))));
      for (const g of extraGames) {
        gameStatusMap.set(g.id, g.status as "scheduled" | "live" | "final");
      }
    }

    const allPlayerIds = Array.from(
      new Set([
        ...(myData?.picks.map((p) => p.playerId) ?? []),
        ...(opponentData?.picks.map((p) => p.playerId) ?? []),
      ])
    );

    const seasonAvgMap = await getSeasonAveragesForPlayers(allPlayerIds);

    const myScore = myData?.totalScore ?? 0;
    const opponentScore = opponentData?.totalScore ?? 0;

    const myExpected = myData
      ? await computeExpectedFinalScore(myData.picks, seasonAvgMap, gameStatusMap)
      : 0;
    const opponentExpected = opponentData
      ? await computeExpectedFinalScore(opponentData.picks, seasonAvgMap, gameStatusMap)
      : 0;

    const { myWinPct, opponentWinPct } = computeWinProbability(myExpected, opponentExpected);

    const myPicks = myData
      ? myData.picks.map((p) => ({
          id: p.id,
          playerId: p.playerId,
          gameId: p.gameId,
          positionSlot: p.positionSlot,
          fantasyScore: p.fantasyScore,
          player: p.player,
          statLine: p.statLine,
          liveScore: p.liveScore,
        }))
      : [];

    const opponentPicks =
      locked && opponentData
        ? opponentData.picks.map((p) => ({
            id: p.id,
            playerId: p.playerId,
            gameId: p.gameId,
            positionSlot: p.positionSlot,
            fantasyScore: p.fantasyScore,
            player: p.player,
            statLine: p.statLine,
            liveScore: p.liveScore,
          }))
        : [];

    res.json({
      myScore: Math.round(myScore * 100) / 100,
      myWinPct,
      opponentScore: Math.round(opponentScore * 100) / 100,
      opponentWinPct,
      myPicks,
      opponentPicks,
      locked,
      hasOpponentLineup: opponentData !== null,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get live matchup");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
