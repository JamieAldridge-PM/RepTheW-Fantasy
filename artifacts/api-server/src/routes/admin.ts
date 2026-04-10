import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { gamesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import type { Request, Response, NextFunction } from "express";
import { upsertStatLines } from "../lib/upsertStatLines";
import { statIngestionService } from "../lib/statIngestion";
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

router.get("/admin/ingestion-status", requireAdmin, async (req, res): Promise<void> => {
  try {
    const status = statIngestionService.getStatus();
    res.json(status);
  } catch (err) {
    req.log.error({ err }, "Failed to get ingestion status");
    res.status(500).json({ error: "Internal server error" });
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

export default router;
