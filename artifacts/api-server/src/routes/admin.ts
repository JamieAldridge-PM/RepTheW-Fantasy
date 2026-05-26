import { Router, type IRouter } from "express";
import { getFlags, setFlags } from "../lib/featureFlags";
import { db } from "@workspace/db";
import {
  gamesTable,
  slatesTable,
  usersTable,
  playersTable,
  lineupsTable,
  lineupPicksTable,
  playerStatLinesTable,
  scoreEventsTable,
  leaderboardEntriesTable,
  leaguesTable,
  leagueMembersTable,
} from "@workspace/db";
import { runResolutionJob } from "../lib/slateResolutionJob";
import { runLockJob } from "../lib/lockJob";
import { eq, and, inArray } from "drizzle-orm";
import type { Request, Response, NextFunction } from "express";
import { upsertStatLines } from "../lib/upsertStatLines";
import { statIngestionService } from "../lib/statIngestion";
import { dailyGameImportService, importGamesForDate } from "../lib/dailyGameImport";
import {
  fetchWnbaGamesByDate,
  fetchWnbaBoxScores,
  mapBDLStatsToInternal,
  BDLAuthError,
  BDLApiError,
} from "../lib/balldontlie";
import { scoreStatLine } from "../lib/scoring";
import type { StatInput, ScoringEvent } from "../lib/scoring";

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

router.get("/admin/feature-flags", requireAdmin, (req, res): void => {
  res.json({ flags: getFlags() });
});

router.patch("/admin/feature-flags", requireAdmin, (req, res): void => {
  const updates = req.body as Record<string, unknown>;
  const valid: Record<string, boolean> = {};
  for (const [key, val] of Object.entries(updates)) {
    if (typeof val === "boolean") valid[key] = val;
  }
  setFlags(valid);
  res.json({ flags: getFlags() });
});

router.get("/admin/ingestion-status", requireAdmin, async (req, res): Promise<void> => {
  try {
    const statIngestion = statIngestionService.getStatus();
    const gameImport = dailyGameImportService.getStatus();
    res.json({ statIngestion, gameImport });
  } catch (err) {
    req.log.error({ err }, "Failed to get ingestion status");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/admin/import-games", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { date } = req.body as { date?: string };
    const dateStr = date ?? new Date().toISOString().slice(0, 10);
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(dateStr)) {
      res.status(400).json({ error: "date must be in YYYY-MM-DD format" });
      return;
    }
    const result = await importGamesForDate(dateStr);
    res.json({ success: true, ...result });
  } catch (err) {
    req.log.error({ err }, "Failed to import games");
    if (err instanceof Error && err.name === "BDLAuthError") {
      res.status(403).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : "Internal server error" });
  }
});

// --- Admin Simulator Endpoints ---

router.get("/admin/sim/games", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { date } = req.query;
    if (!date || typeof date !== "string") {
      res.status(400).json({ error: "date query parameter is required (YYYY-MM-DD)" });
      return;
    }

    const games = await fetchWnbaGamesByDate(date);

    const mapped = games.map((g) => ({
      bdlGameId: g.id,
      status: g.status,
      homeTeam: g.home_team
        ? { id: g.home_team.id, abbreviation: g.home_team.abbreviation, fullName: g.home_team.full_name }
        : null,
      visitorTeam: g.visitor_team
        ? { id: g.visitor_team.id, abbreviation: g.visitor_team.abbreviation, fullName: g.visitor_team.full_name }
        : null,
      homeTeamScore: g.home_score,
      visitorTeamScore: g.away_score,
      date: g.date ?? date,
    }));

    res.json({ data: mapped });
  } catch (err) {
    if (err instanceof BDLAuthError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    if (err instanceof BDLApiError) {
      const statusCode = err.statusCode === 404 ? 404 : 502;
      res.status(statusCode).json({ error: err.message });
      return;
    }
    req.log.error({ err }, "Failed to fetch sim games");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/admin/sim/box-score", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { bdlGameId } = req.query;
    if (!bdlGameId || typeof bdlGameId !== "string") {
      res.status(400).json({ error: "bdlGameId query parameter is required" });
      return;
    }

    const rawStats = await fetchWnbaBoxScores(bdlGameId);

    const players = rawStats.map((s) => {
      const mapped = mapBDLStatsToInternal(s);
      return {
        bdlPlayerId: mapped.externalPlayerId,
        name: mapped.playerName,
        team: s.team?.abbreviation ?? "UNK",
        stats: {
          pts: mapped.pts,
          reb: mapped.reb,
          ast: mapped.ast,
          stl: mapped.stl,
          blk: mapped.blk,
          tov: mapped.tov,
          oreb: mapped.oreb,
          fga: mapped.fga,
          fta: mapped.fta,
        },
      };
    });

    const byTeam: Record<string, typeof players> = {};
    for (const p of players) {
      if (!byTeam[p.team]) byTeam[p.team] = [];
      byTeam[p.team].push(p);
    }

    res.json({ data: players, byTeam });
  } catch (err) {
    if (err instanceof BDLAuthError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    if (err instanceof BDLApiError) {
      res.status(502).json({ error: err.message });
      return;
    }
    req.log.error({ err }, "Failed to fetch sim box score");
    res.status(500).json({ error: "Internal server error" });
  }
});

interface SimPlayerRole {
  bdlPlayerId: number;
  role: "guard" | "forward" | "wildcard";
}

function distributeStatAcrossQuarters(total: number): number[] {
  if (total === 0) return [0, 0, 0, 0];

  const weights = [
    0.2 + Math.random() * 0.15,
    0.2 + Math.random() * 0.15,
    0.2 + Math.random() * 0.15,
    0.2 + Math.random() * 0.15,
  ];
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const normalized = weights.map((w) => w / weightSum);

  const result: number[] = [];
  let remaining = total;
  for (let i = 0; i < 3; i++) {
    const share = Math.round(normalized[i] * total);
    const clamped = Math.min(share, remaining);
    result.push(clamped);
    remaining -= clamped;
  }
  result.push(Math.max(0, remaining));
  return result;
}

const WIN_THRESHOLD = 100;

router.post("/admin/sim/run", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { bdlGameId, players, winThreshold } = req.body as {
      bdlGameId: number;
      players: SimPlayerRole[];
      winThreshold?: number;
    };

    if (!bdlGameId) {
      res.status(400).json({ error: "bdlGameId is required" });
      return;
    }

    if (!players || !Array.isArray(players) || players.length !== 3) {
      res.status(400).json({ error: "players must be an array of exactly 3 {bdlPlayerId, role} objects" });
      return;
    }

    const roles = players.map((p) => p.role);
    if (!roles.includes("guard") || !roles.includes("forward") || !roles.includes("wildcard")) {
      res.status(400).json({ error: "players must include exactly one guard, one forward, and one wildcard" });
      return;
    }

    const threshold = typeof winThreshold === "number" ? winThreshold : WIN_THRESHOLD;

    const rawStats = await fetchWnbaBoxScores(String(bdlGameId));
    const statsMap = new Map<number, ReturnType<typeof mapBDLStatsToInternal>>();
    const nameMap = new Map<number, string>();
    const teamMap = new Map<number, string>();

    for (const s of rawStats) {
      const mapped = mapBDLStatsToInternal(s);
      statsMap.set(mapped.externalPlayerId, mapped);
      nameMap.set(mapped.externalPlayerId, mapped.playerName);
      teamMap.set(mapped.externalPlayerId, s.team?.abbreviation ?? "UNK");
    }

    const statKeys = ["pts", "reb", "ast", "stl", "blk", "tov", "oreb", "fga", "fta"] as const;

    const simulatedPlayers = players.map((playerRole) => {
      const mapped = statsMap.get(playerRole.bdlPlayerId);
      if (!mapped) {
        const err = new Error(`Player ${playerRole.bdlPlayerId} not found in game ${bdlGameId} box score`);
        (err as NodeJS.ErrnoException).code = "PLAYER_NOT_IN_GAME";
        throw err;
      }

      const name = nameMap.get(playerRole.bdlPlayerId) ?? "Unknown";
      const team = teamMap.get(playerRole.bdlPlayerId) ?? "UNK";

      const finalStats = {
        pts: mapped.pts,
        reb: mapped.reb,
        ast: mapped.ast,
        stl: mapped.stl,
        blk: mapped.blk,
        tov: mapped.tov,
        oreb: mapped.oreb,
        fga: mapped.fga,
        fta: mapped.fta,
      };

      const quarterBreakdowns: Record<string, number[]> = {};
      for (const key of statKeys) {
        quarterBreakdowns[key] = distributeStatAcrossQuarters(finalStats[key]);
      }

      const quarters: Array<{
        quarterLabel: string;
        stats: Record<string, number>;
        cumulativeStats: Record<string, number>;
        fantasyScore: number;
        cumulativeFantasyScore: number;
      }> = [];

      for (let q = 0; q < 4; q++) {
        const qStats: Record<string, number> = {};
        const cumStats: Record<string, number> = {};

        for (const key of statKeys) {
          qStats[key] = quarterBreakdowns[key][q];
          cumStats[key] = 0;
          for (let prevQ = 0; prevQ <= q; prevQ++) {
            cumStats[key] += quarterBreakdowns[key][prevQ];
          }
        }

        const qScoreResult = scoreStatLine({
          pts: qStats.pts,
          reb: qStats.reb,
          ast: qStats.ast,
          stl: qStats.stl,
          blk: qStats.blk,
          tov: qStats.tov,
          oreb: qStats.oreb,
          fga: qStats.fga,
          fta: qStats.fta,
        });

        const cumScoreInput: StatInput = {
          pts: cumStats.pts,
          reb: cumStats.reb,
          ast: cumStats.ast,
          stl: cumStats.stl,
          blk: cumStats.blk,
          tov: cumStats.tov,
          oreb: cumStats.oreb,
          fga: cumStats.fga,
          fta: cumStats.fta,
          q1Pts: quarterBreakdowns["pts"][0],
          q2Pts: q >= 1 ? quarterBreakdowns["pts"][1] : 0,
          q3Pts: q >= 2 ? quarterBreakdowns["pts"][2] : 0,
          q4Pts: q >= 3 ? quarterBreakdowns["pts"][3] : 0,
        };

        const cumScoreResult = scoreStatLine(cumScoreInput);

        quarters.push({
          quarterLabel: `Q${q + 1}`,
          stats: qStats,
          cumulativeStats: cumStats,
          fantasyScore: qScoreResult.fantasyScore,
          cumulativeFantasyScore: cumScoreResult.fantasyScore,
        });
      }

      const finalScoreInput: StatInput = {
        ...finalStats,
        q1Pts: quarterBreakdowns["pts"][0],
        q2Pts: quarterBreakdowns["pts"][1],
        q3Pts: quarterBreakdowns["pts"][2],
        q4Pts: quarterBreakdowns["pts"][3],
      };

      const finalScoreResult = scoreStatLine(finalScoreInput);

      return {
        bdlPlayerId: playerRole.bdlPlayerId,
        role: playerRole.role,
        name,
        team,
        quarters,
        finalStats,
        finalFantasyScore: finalScoreResult.fantasyScore,
        scoringEvents: finalScoreResult.events,
      };
    });

    const totalLineupScore = simulatedPlayers.reduce((sum, p) => sum + p.finalFantasyScore, 0);
    const outcome = totalLineupScore >= threshold ? "WIN" : "LOSS";

    res.json({
      bdlGameId,
      players: simulatedPlayers,
      totalLineupScore: Math.round(totalLineupScore * 100) / 100,
      winThreshold: threshold,
      outcome,
    });
  } catch (err) {
    if (err instanceof BDLAuthError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    if (err instanceof BDLApiError) {
      res.status(502).json({ error: err.message });
      return;
    }
    if (err instanceof Error && (err as NodeJS.ErrnoException).code === "PLAYER_NOT_IN_GAME") {
      res.status(400).json({ error: err.message });
      return;
    }
    req.log.error({ err }, "Failed to run simulation");
    res.status(500).json({ error: "Internal server error" });
  }
});

// --- Demo Seed / Reset Endpoints ---

const DEMO_USER_EMAIL = "demo@fullcourtpress.app";
const DEMO_USER_USERNAME = "demo_user";
const DEMO_GAME_EXTERNAL_ID = "DEMO_SIM_GAME";
const DEMO_LEAGUE_INVITE_CODE = "DEMO_LEAGUE_CODE";

const DEMO_OPPONENTS = [
  { email: "demo_opp1@fullcourtpress.app", username: "demo_opp1" },
  { email: "demo_opp2@fullcourtpress.app", username: "demo_opp2" },
  { email: "demo_opp3@fullcourtpress.app", username: "demo_opp3" },
];

const ROLE_TO_POSITION: Record<string, string> = {
  guard: "G",
  forward: "F",
  wildcard: "F",
};

const ROLE_TO_SLOT: Record<string, string> = {
  guard: "G1",
  forward: "F1",
  wildcard: "F2",
};

async function getOrCreateUser(email: string, username: string): Promise<number> {
  const existing = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.email, email));
  if (existing.length > 0) return existing[0].id;

  const inserted = await db
    .insert(usersTable)
    .values({ email, username })
    .returning({ id: usersTable.id });
  return inserted[0].id;
}

async function upsertPlayerByName(name: string, team: string, position: string): Promise<number> {
  const existing = await db
    .select({ id: playersTable.id })
    .from(playersTable)
    .where(eq(playersTable.name, name));
  if (existing.length > 0) return existing[0].id;

  const inserted = await db
    .insert(playersTable)
    .values({ name, team, position, isActive: true })
    .returning({ id: playersTable.id });
  return inserted[0].id;
}

function getTodayDateString(): string {
  return new Date().toISOString().split("T")[0];
}

function getWeekOfMonday(): string {
  const today = new Date();
  const day = today.getDay();
  const diff = (day === 0 ? -6 : 1) - day;
  const monday = new Date(today);
  monday.setDate(today.getDate() + diff);
  return monday.toISOString().split("T")[0];
}

interface SeedSimPlayer {
  bdlPlayerId: number;
  role: string;
  name: string;
  team: string;
  quarters: Array<{
    quarterLabel: string;
    stats: Record<string, number>;
    cumulativeStats: Record<string, number>;
    fantasyScore: number;
    cumulativeFantasyScore: number;
  }>;
  finalStats: {
    pts: number; reb: number; ast: number; stl: number; blk: number;
    tov: number; oreb: number; fga: number; fta: number;
  };
  finalFantasyScore: number;
  scoringEvents: Array<{ category: string; eventType: string; points: number; description: string }>;
}

interface SeedSimResult {
  bdlGameId: number;
  players: SeedSimPlayer[];
  totalLineupScore: number;
  winThreshold: number;
  outcome: "WIN" | "LOSS";
}

async function clearDemoLineupForUser(userId: number, slateId: number, gameId: number): Promise<void> {
  const existing = await db
    .select({ id: lineupsTable.id })
    .from(lineupsTable)
    .where(and(eq(lineupsTable.userId, userId), eq(lineupsTable.slateId, slateId)));
  if (existing.length > 0) {
    const lId = existing[0].id;
    await db.delete(lineupPicksTable).where(eq(lineupPicksTable.lineupId, lId));
    await db.delete(lineupsTable).where(eq(lineupsTable.id, lId));
  }
}

async function getOrCreateDemoLeague(demoUserId: number): Promise<number> {
  const existing = await db
    .select({ id: leaguesTable.id })
    .from(leaguesTable)
    .where(eq(leaguesTable.inviteCode, DEMO_LEAGUE_INVITE_CODE));
  if (existing.length > 0) return existing[0].id;

  const [league] = await db
    .insert(leaguesTable)
    .values({ name: "Demo League", createdBy: demoUserId, inviteCode: DEMO_LEAGUE_INVITE_CODE })
    .returning({ id: leaguesTable.id });
  return league.id;
}

async function ensureLeagueMember(leagueId: number, userId: number): Promise<void> {
  const existing = await db
    .select({ id: leagueMembersTable.id })
    .from(leagueMembersTable)
    .where(and(eq(leagueMembersTable.leagueId, leagueId), eq(leagueMembersTable.userId, userId)));
  if (existing.length === 0) {
    await db.insert(leagueMembersTable).values({ leagueId, userId });
  }
}

router.post("/admin/sim/seed", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { simResult, gameState, homeTeam, awayTeam } = req.body as {
      simResult: SeedSimResult;
      gameState: "scheduled" | "live" | "final";
      homeTeam: string;
      awayTeam: string;
    };

    if (!simResult || !gameState || !homeTeam || !awayTeam) {
      res.status(400).json({ error: "simResult, gameState, homeTeam, and awayTeam are required" });
      return;
    }

    if (!["scheduled", "live", "final"].includes(gameState)) {
      res.status(400).json({ error: "gameState must be scheduled, live, or final" });
      return;
    }

    const today = getTodayDateString();
    const weekOf = getWeekOfMonday();

    // 1. Ensure demo users exist (demo user + 3 simulated opponents)
    const demoUserId = await getOrCreateUser(DEMO_USER_EMAIL, DEMO_USER_USERNAME);
    const opponentIds: number[] = [];
    for (const opp of DEMO_OPPONENTS) {
      opponentIds.push(await getOrCreateUser(opp.email, opp.username));
    }

    // 2. Upsert demo league and add all demo users as members so Live tab can find opponents
    const leagueId = await getOrCreateDemoLeague(demoUserId);
    for (const uid of [demoUserId, ...opponentIds]) {
      await ensureLeagueMember(leagueId, uid);
    }

    // 3. Upsert game with today's tip-off time (7:30 PM ET = 23:30 UTC)
    const tipOffAt = new Date(`${today}T23:30:00.000Z`);

    const existingGame = await db
      .select({ id: gamesTable.id })
      .from(gamesTable)
      .where(eq(gamesTable.externalId, DEMO_GAME_EXTERNAL_ID));

    let gameId: number;
    if (existingGame.length > 0) {
      gameId = existingGame[0].id;
      await db
        .update(gamesTable)
        .set({ homeTeam, awayTeam, tipOffAt, status: gameState })
        .where(eq(gamesTable.id, gameId));
    } else {
      const [g] = await db
        .insert(gamesTable)
        .values({ homeTeam, awayTeam, tipOffAt, status: gameState, externalId: DEMO_GAME_EXTERNAL_ID })
        .returning({ id: gamesTable.id });
      gameId = g.id;
    }

    // 4. Upsert slate for today
    const existingSlate = await db
      .select({ id: slatesTable.id, gameIds: slatesTable.gameIds })
      .from(slatesTable)
      .where(eq(slatesTable.gameDate, today));

    let slateId: number;
    if (existingSlate.length > 0) {
      slateId = existingSlate[0].id;
      const currentIds = (existingSlate[0].gameIds as number[]) ?? [];
      if (!currentIds.includes(gameId)) {
        await db.update(slatesTable).set({ gameIds: [...currentIds, gameId] }).where(eq(slatesTable.id, slateId));
      }
    } else {
      const [s] = await db
        .insert(slatesTable)
        .values({ gameDate: today, gameIds: [gameId] })
        .returning({ id: slatesTable.id });
      slateId = s.id;
    }

    // 5. Upsert players for the 3 simulated players
    const playerIdMap: Record<number, number> = {};
    const playerIdList: number[] = [];
    for (const p of simResult.players) {
      const playerId = await upsertPlayerByName(p.name, p.team, ROLE_TO_POSITION[p.role] ?? "F");
      playerIdMap[p.bdlPlayerId] = playerId;
      playerIdList.push(playerId);
    }

    // 6. Create demo user lineup (clean up first)
    await clearDemoLineupForUser(demoUserId, slateId, gameId);
    const [lineupRow] = await db
      .insert(lineupsTable)
      .values({ userId: demoUserId, slateId, totalScore: "0" })
      .returning({ id: lineupsTable.id });
    const lineupId = lineupRow.id;

    for (const p of simResult.players) {
      await db.insert(lineupPicksTable).values({
        lineupId,
        playerId: playerIdMap[p.bdlPlayerId],
        gameId,
        positionSlot: ROLE_TO_SLOT[p.role] ?? "F2",
      });
    }

    // 7. Always clear any existing stat lines/events for this game (ensures idempotency across mode transitions)
    const existingStatLines = await db
      .select({ id: playerStatLinesTable.id })
      .from(playerStatLinesTable)
      .where(eq(playerStatLinesTable.gameId, gameId));

    if (existingStatLines.length > 0) {
      const statLineIds = existingStatLines.map((s) => s.id);
      await db.delete(scoreEventsTable).where(inArray(scoreEventsTable.playerStatLineId, statLineIds));
      await db.delete(playerStatLinesTable).where(eq(playerStatLinesTable.gameId, gameId));
    }

    // 8. Insert stat lines and score events only for live or final states
    let demoTotalScore = 0;
    if (gameState !== "scheduled") {
      for (const p of simResult.players) {
        const playerId = playerIdMap[p.bdlPlayerId];

        let statsToUse: StatInput;
        if (gameState === "live") {
          const q3Cum = p.quarters[2]?.cumulativeStats ?? p.finalStats;
          statsToUse = {
            pts: q3Cum.pts ?? 0,
            reb: q3Cum.reb ?? 0,
            ast: q3Cum.ast ?? 0,
            stl: q3Cum.stl ?? 0,
            blk: q3Cum.blk ?? 0,
            tov: q3Cum.tov ?? 0,
            oreb: q3Cum.oreb ?? 0,
            fga: q3Cum.fga ?? 0,
            fta: q3Cum.fta ?? 0,
            q1Pts: p.quarters[0]?.stats.pts ?? 0,
            q2Pts: p.quarters[1]?.stats.pts ?? 0,
            q3Pts: p.quarters[2]?.stats.pts ?? 0,
            q4Pts: 0,
          };
        } else {
          statsToUse = {
            ...p.finalStats,
            q1Pts: p.quarters[0]?.stats.pts ?? 0,
            q2Pts: p.quarters[1]?.stats.pts ?? 0,
            q3Pts: p.quarters[2]?.stats.pts ?? 0,
            q4Pts: p.quarters[3]?.stats.pts ?? 0,
          };
        }

        const { events, fantasyScore } = scoreStatLine(statsToUse);
        demoTotalScore += fantasyScore;

        const [statLineRow] = await db
          .insert(playerStatLinesTable)
          .values({
            playerId,
            gameId,
            pts: statsToUse.pts,
            reb: statsToUse.reb,
            ast: statsToUse.ast,
            stl: statsToUse.stl,
            blk: statsToUse.blk,
            tov: statsToUse.tov,
            oreb: statsToUse.oreb ?? 0,
            fga: statsToUse.fga ?? 0,
            fta: statsToUse.fta ?? 0,
            q1Pts: statsToUse.q1Pts ?? 0,
            q2Pts: statsToUse.q2Pts ?? 0,
            q3Pts: statsToUse.q3Pts ?? 0,
            q4Pts: statsToUse.q4Pts ?? 0,
            clutchPts: 0, clutchReb: 0, clutchAst: 0, clutchStl: 0, clutchBlk: 0, clutchTov: 0,
            fantasyScore: fantasyScore.toString(),
          })
          .returning({ id: playerStatLinesTable.id });

        if (events.length > 0) {
          await db.insert(scoreEventsTable).values(
            events.map((e) => ({
              playerStatLineId: statLineRow.id,
              category: e.category,
              eventType: e.eventType,
              points: e.points.toString(),
              description: e.description,
            }))
          );
        }

        await db
          .update(lineupPicksTable)
          .set({ fantasyScore: fantasyScore.toString() })
          .where(and(eq(lineupPicksTable.lineupId, lineupId), eq(lineupPicksTable.playerId, playerId)));
      }
    }

    // Update demo user lineup total score
    await db.update(lineupsTable).set({ totalScore: demoTotalScore.toString() }).where(eq(lineupsTable.id, lineupId));

    // 9. Always create opponent lineups so Leaderboard + Live tab find them in all seed modes
    // For scheduled: scores are 0; for live/final: proportional scores
    const oppScoreMultipliers = [0.82 + Math.random() * 0.12, 0.65 + Math.random() * 0.12, 0.48 + Math.random() * 0.12];

    for (let i = 0; i < opponentIds.length; i++) {
      const oppId = opponentIds[i];
      const oppTotalScore = gameState !== "scheduled"
        ? Math.round(demoTotalScore * oppScoreMultipliers[i] * 100) / 100
        : 0;

      await clearDemoLineupForUser(oppId, slateId, gameId);
      const [oppLineupRow] = await db
        .insert(lineupsTable)
        .values({ userId: oppId, slateId, totalScore: oppTotalScore.toString() })
        .returning({ id: lineupsTable.id });

      for (const p of simResult.players) {
        const pickFantasyScore = gameState !== "scheduled"
          ? Math.round(p.finalFantasyScore * oppScoreMultipliers[i] * 100) / 100
          : 0;
        await db.insert(lineupPicksTable).values({
          lineupId: oppLineupRow.id,
          playerId: playerIdMap[p.bdlPlayerId],
          gameId,
          positionSlot: ROLE_TO_SLOT[p.role] ?? "F2",
          fantasyScore: pickFantasyScore.toString(),
        });
      }
    }

    // 10. Write leaderboard_entries for any route that reads them directly (always, all modes)
    const allDemoUserIds = [demoUserId, ...opponentIds];
    for (const uid of allDemoUserIds) {
      await db.delete(leaderboardEntriesTable).where(
        and(eq(leaderboardEntriesTable.userId, uid), eq(leaderboardEntriesTable.weekOf, weekOf))
      );
    }

    const leaderboardData = [
      { userId: demoUserId, score: demoTotalScore },
      ...opponentIds.map((uid, i) => ({
        userId: uid,
        score: gameState !== "scheduled" ? Math.round(demoTotalScore * oppScoreMultipliers[i] * 100) / 100 : 0,
      })),
    ].sort((a, b) => b.score - a.score);

    for (let i = 0; i < leaderboardData.length; i++) {
      await db.insert(leaderboardEntriesTable).values({
        userId: leaderboardData[i].userId,
        scope: "global",
        totalScore: leaderboardData[i].score.toString(),
        rank: i + 1,
        weekOf,
      });
    }

    res.json({
      success: true,
      gameId,
      slateId,
      lineupId,
      demoUserId,
      leagueId,
      gameState,
      today,
      message: `Demo data seeded. Check the mobile app Home, Picks, ${gameState !== "scheduled" ? "Live, and Leaderboard" : "and Picks"} tabs.`,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to seed demo data");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/admin/sim/reset-demo", requireAdmin, async (req, res): Promise<void> => {
  try {
    const today = getTodayDateString();
    const weekOf = getWeekOfMonday();

    // Find all demo user IDs
    const demoEmailList = [DEMO_USER_EMAIL, ...DEMO_OPPONENTS.map((o) => o.email)];
    const demoUsers = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(inArray(usersTable.email, demoEmailList));
    const demoUserIds = demoUsers.map((u) => u.id);

    // Find the demo game
    const demoGames = await db
      .select({ id: gamesTable.id })
      .from(gamesTable)
      .where(eq(gamesTable.externalId, DEMO_GAME_EXTERNAL_ID));

    if (demoGames.length === 0 && demoUserIds.length === 0) {
      res.json({ success: true, message: "No demo data found to clear" });
      return;
    }

    if (demoGames.length > 0) {
      const gameId = demoGames[0].id;

      // Delete score events and stat lines for this game
      const statLines = await db
        .select({ id: playerStatLinesTable.id })
        .from(playerStatLinesTable)
        .where(eq(playerStatLinesTable.gameId, gameId));

      if (statLines.length > 0) {
        const statLineIds = statLines.map((s) => s.id);
        await db.delete(scoreEventsTable).where(inArray(scoreEventsTable.playerStatLineId, statLineIds));
        await db.delete(playerStatLinesTable).where(eq(playerStatLinesTable.gameId, gameId));
      }

      // Delete all lineup picks tied to this game (demo user + opponents)
      const picks = await db
        .select({ id: lineupPicksTable.id, lineupId: lineupPicksTable.lineupId })
        .from(lineupPicksTable)
        .where(eq(lineupPicksTable.gameId, gameId));

      const lineupIds = [...new Set(picks.map((p) => p.lineupId))];
      if (picks.length > 0) {
        await db.delete(lineupPicksTable).where(eq(lineupPicksTable.gameId, gameId));
      }

      // Delete associated lineups
      if (lineupIds.length > 0) {
        await db.delete(lineupsTable).where(inArray(lineupsTable.id, lineupIds));
      }

      // Remove game from slate game_ids
      const slates = await db
        .select({ id: slatesTable.id, gameIds: slatesTable.gameIds })
        .from(slatesTable)
        .where(eq(slatesTable.gameDate, today));

      for (const slate of slates) {
        const currentIds = (slate.gameIds as number[]) ?? [];
        const updatedIds = currentIds.filter((id) => id !== gameId);
        if (updatedIds.length === 0) {
          await db.delete(slatesTable).where(eq(slatesTable.id, slate.id));
        } else {
          await db.update(slatesTable).set({ gameIds: updatedIds }).where(eq(slatesTable.id, slate.id));
        }
      }

      // Delete the game
      await db.delete(gamesTable).where(eq(gamesTable.id, gameId));
    }

    // Delete leaderboard entries for demo users this week
    if (demoUserIds.length > 0) {
      await db.delete(leaderboardEntriesTable).where(
        and(
          inArray(leaderboardEntriesTable.userId, demoUserIds),
          eq(leaderboardEntriesTable.weekOf, weekOf)
        )
      );
    }

    // Clean up demo league members and league
    const demoLeague = await db
      .select({ id: leaguesTable.id })
      .from(leaguesTable)
      .where(eq(leaguesTable.inviteCode, DEMO_LEAGUE_INVITE_CODE));

    if (demoLeague.length > 0) {
      const leagueId = demoLeague[0].id;
      await db.delete(leagueMembersTable).where(eq(leagueMembersTable.leagueId, leagueId));
      await db.delete(leaguesTable).where(eq(leaguesTable.id, leagueId));
    }

    res.json({ success: true, message: "Demo data cleared successfully" });
  } catch (err) {
    req.log.error({ err }, "Failed to reset demo data");
    res.status(500).json({ error: "Internal server error" });
  }
});

// --- Slate Job Endpoints ---

router.get("/admin/slates/today", requireAdmin, async (req, res): Promise<void> => {
  try {
    const today = getTodayDateString();
    const slates = await db
      .select({ id: slatesTable.id, gameDate: slatesTable.gameDate })
      .from(slatesTable)
      .where(eq(slatesTable.gameDate, today));
    if (slates.length === 0) {
      res.status(404).json({ error: "No slate found for today" });
      return;
    }
    res.json({ slateId: slates[0].id, gameDate: slates[0].gameDate });
  } catch (err) {
    req.log.error({ err }, "Failed to get today's slate");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/admin/slates/:slateId/lock", requireAdmin, async (req, res): Promise<void> => {
  try {
    const slateId = parseInt(req.params.slateId);
    if (isNaN(slateId)) {
      res.status(400).json({ error: "Invalid slateId" });
      return;
    }

    const slates = await db
      .select({ id: slatesTable.id, gameDate: slatesTable.gameDate })
      .from(slatesTable)
      .where(eq(slatesTable.id, slateId));

    if (slates.length === 0) {
      res.status(404).json({ error: `Slate ${slateId} not found` });
      return;
    }

    const result = await runLockJob(slateId);

    res.json({
      slateId,
      gameDate: slates[0].gameDate,
      globalSession: result.globalSession,
      leagueSessionsCount: result.leagueSessions.length,
      leagueSessions: result.leagueSessions,
      byeEntriesCreated: result.byeEntriesCreated,
      schedulesMarkedPlayed: result.schedulesMarkedPlayed,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to run lock job");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/admin/slates/:slateId/resolve", requireAdmin, async (req, res): Promise<void> => {
  try {
    const slateId = parseInt(req.params.slateId);
    if (isNaN(slateId)) {
      res.status(400).json({ error: "Invalid slateId" });
      return;
    }
    const result = await runResolutionJob(slateId);
    res.json({ slateId, ...result });
  } catch (err) {
    req.log.error({ err }, "Failed to run resolution job");
    res.status(500).json({ error: "Internal server error" });
  }
});


export default router;
