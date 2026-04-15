import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  futuresMarketsTable,
  futuresCandidatesTable,
  futuresOddsSnapshotsTable,
  userFuturesPicksTable,
} from "@workspace/db";
import { eq, desc, and, sql } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import type { Request, Response, NextFunction } from "express";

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

const CURRENT_SEASON = parseInt(process.env.FUTURES_SEASON ?? String(new Date().getFullYear()));

router.get("/futures/markets", requireAuth, async (req, res): Promise<void> => {
  try {
    const userId = req.user!.userId;

    const markets = await db
      .select()
      .from(futuresMarketsTable)
      .where(and(eq(futuresMarketsTable.season, CURRENT_SEASON), eq(futuresMarketsTable.isActive, true)));

    const candidates = await db.select().from(futuresCandidatesTable);

    const latestSnapshots = await db.execute(sql`
      SELECT DISTINCT ON (candidate_id) candidate_id, implied_probability, recorded_at
      FROM futures_odds_snapshots
      ORDER BY candidate_id, recorded_at DESC
    `);

    const snapshotRows = ((latestSnapshots as unknown as { rows?: Array<{ candidate_id: number; implied_probability: string; recorded_at: string }> }).rows ?? latestSnapshots) as Array<{ candidate_id: number; implied_probability: string; recorded_at: string }>;
    const snapshotMap = new Map(snapshotRows.map((s) => [s.candidate_id, s]));

    const userPicks = await db
      .select()
      .from(userFuturesPicksTable)
      .where(eq(userFuturesPicksTable.userId, userId));

    const userPickMap = new Map(userPicks.map((p) => [p.marketId, p]));

    const pickedCandidateIds = userPicks.map((p) => p.candidateId);

    let pickHistoryMap = new Map<number, Array<{ prob: number; recordedAt: string }>>();
    if (pickedCandidateIds.length > 0) {
      const pickHistory = await db.execute(sql`
        SELECT candidate_id, implied_probability, recorded_at
        FROM futures_odds_snapshots
        WHERE candidate_id = ANY(ARRAY[${sql.join(pickedCandidateIds.map((id) => sql`${id}`), sql`, `)}]::int[])
        ORDER BY candidate_id, recorded_at ASC
      `);
      const histRows = ((pickHistory as unknown as { rows?: Array<{ candidate_id: number; implied_probability: string; recorded_at: string }> }).rows ?? pickHistory) as Array<{ candidate_id: number; implied_probability: string; recorded_at: string }>;
      for (const row of histRows) {
        const arr = pickHistoryMap.get(row.candidate_id) ?? [];
        arr.push({ prob: Math.round(parseFloat(row.implied_probability)), recordedAt: row.recorded_at });
        pickHistoryMap.set(row.candidate_id, arr);
      }
    }

    const result = markets.map((market) => {
      const marketCandidates = candidates
        .filter((c) => c.marketId === market.id && c.isActive)
        .map((c) => {
          const snap = snapshotMap.get(c.id);
          return { ...c, currentProb: snap ? parseFloat(snap.implied_probability) : 0 };
        })
        .sort((a, b) => b.currentProb - a.currentProb);

      const leader = marketCandidates[0] ?? null;
      const userPick = userPickMap.get(market.id) ?? null;

      let currentProbForPick: number | null = null;
      if (userPick) {
        const snap = snapshotMap.get(userPick.candidateId);
        currentProbForPick = snap ? parseFloat(snap.implied_probability) : parseFloat(userPick.probAtLock);
      }

      return {
        id: market.id,
        season: market.season,
        category: market.category,
        title: market.title,
        description: market.description,
        isResolved: market.isResolved,
        candidates: marketCandidates.map((c) => ({
          candidateId: c.id,
          name: c.name,
          team: c.team,
          position: c.position,
          probability: Math.round(c.currentProb),
        })),
        leader: leader
          ? {
              candidateId: leader.id,
              name: leader.name,
              team: leader.team,
              position: leader.position,
              probability: Math.round(leader.currentProb),
            }
          : null,
        userPick: userPick
          ? {
              candidateId: userPick.candidateId,
              candidateName: marketCandidates.find((c) => c.id === userPick.candidateId)?.name ?? "",
              candidateTeam: marketCandidates.find((c) => c.id === userPick.candidateId)?.team ?? null,
              probAtLock: Math.round(parseFloat(userPick.probAtLock)),
              currentProb: currentProbForPick !== null ? Math.round(currentProbForPick) : null,
              lockedAt: userPick.lockedAt,
              isCorrect: market.isResolved && market.winnerCandidateId === userPick.candidateId ? true : market.isResolved ? false : null,
              history: pickHistoryMap.get(userPick.candidateId) ?? [],
            }
          : null,
      };
    });

    res.json(result);
  } catch (err) {
    req.log.error({ err }, "Failed to get futures markets");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/futures/markets/:id/candidates", requireAuth, async (req, res): Promise<void> => {
  try {
    const marketId = parseInt(String(req.params.id));
    if (isNaN(marketId)) {
      res.status(400).json({ error: "Invalid market ID" });
      return;
    }

    const userId = req.user!.userId;

    const markets = await db.select().from(futuresMarketsTable).where(eq(futuresMarketsTable.id, marketId));
    if (markets.length === 0) {
      res.status(404).json({ error: "Market not found" });
      return;
    }
    const market = markets[0];

    const candidates = await db
      .select()
      .from(futuresCandidatesTable)
      .where(and(eq(futuresCandidatesTable.marketId, marketId), eq(futuresCandidatesTable.isActive, true)));

    const latestSnapshots = await db.execute(sql`
      SELECT DISTINCT ON (candidate_id) candidate_id, implied_probability, recorded_at
      FROM futures_odds_snapshots
      WHERE candidate_id = ANY(${sql`ARRAY[${sql.join(candidates.map((c) => sql`${c.id}`), sql`, `)}]::int[]`})
      ORDER BY candidate_id, recorded_at DESC
    `);

    const snapshotRows = ((latestSnapshots as unknown as { rows?: Array<{ candidate_id: number; implied_probability: string; recorded_at: string }> }).rows ?? latestSnapshots) as Array<{ candidate_id: number; implied_probability: string; recorded_at: string }>;
    const snapshotMap = new Map(snapshotRows.map((s) => [s.candidate_id, s]));

    const allSnapshotsForMarket = candidates.length > 0
      ? await db.execute(sql`
          SELECT candidate_id, implied_probability, recorded_at
          FROM futures_odds_snapshots
          WHERE candidate_id = ANY(${sql`ARRAY[${sql.join(candidates.map((c) => sql`${c.id}`), sql`, `)}]::int[]`})
          ORDER BY candidate_id, recorded_at ASC
        `)
      : { rows: [] };

    const allSnapshotRows = ((allSnapshotsForMarket as unknown as { rows?: Array<{ candidate_id: number; implied_probability: string; recorded_at: string }> }).rows ?? allSnapshotsForMarket) as Array<{ candidate_id: number; implied_probability: string; recorded_at: string }>;
    const historyMap = new Map<number, Array<{ prob: number; recordedAt: string }>>();
    for (const row of allSnapshotRows) {
      if (!historyMap.has(row.candidate_id)) historyMap.set(row.candidate_id, []);
      historyMap.get(row.candidate_id)!.push({ prob: Math.round(parseFloat(row.implied_probability)), recordedAt: row.recorded_at });
    }

    const userPicks = await db
      .select()
      .from(userFuturesPicksTable)
      .where(and(eq(userFuturesPicksTable.userId, userId), eq(userFuturesPicksTable.marketId, marketId)));
    const userPick = userPicks[0] ?? null;

    const ranked = candidates
      .map((c) => {
        const snap = snapshotMap.get(c.id);
        return {
          id: c.id,
          name: c.name,
          team: c.team,
          position: c.position,
          probability: snap ? Math.round(parseFloat(snap.implied_probability)) : 0,
          history: historyMap.get(c.id) ?? [],
          isUserPick: userPick?.candidateId === c.id,
        };
      })
      .sort((a, b) => b.probability - a.probability);

    res.json({
      market: {
        id: market.id,
        category: market.category,
        title: market.title,
        description: market.description,
        isResolved: market.isResolved,
      },
      candidates: ranked,
      userPickCandidateId: userPick?.candidateId ?? null,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get futures market candidates");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/futures/markets/:id/pick", requireAuth, async (req, res): Promise<void> => {
  try {
    const marketId = parseInt(String(req.params.id));
    if (isNaN(marketId)) {
      res.status(400).json({ error: "Invalid market ID" });
      return;
    }

    const userId = req.user!.userId;
    const { candidateId } = req.body as { candidateId?: number };

    if (!candidateId || isNaN(candidateId)) {
      res.status(400).json({ error: "candidateId is required" });
      return;
    }

    const markets = await db.select().from(futuresMarketsTable).where(eq(futuresMarketsTable.id, marketId));
    if (markets.length === 0) {
      res.status(404).json({ error: "Market not found" });
      return;
    }
    const market = markets[0];
    if (market.isResolved) {
      res.status(400).json({ error: "This market has already been resolved" });
      return;
    }

    const candidates = await db
      .select()
      .from(futuresCandidatesTable)
      .where(and(eq(futuresCandidatesTable.id, candidateId), eq(futuresCandidatesTable.marketId, marketId)));
    if (candidates.length === 0) {
      res.status(404).json({ error: "Candidate not found in this market" });
      return;
    }

    const existingPicks = await db
      .select()
      .from(userFuturesPicksTable)
      .where(and(eq(userFuturesPicksTable.userId, userId), eq(userFuturesPicksTable.marketId, marketId)));
    if (existingPicks.length > 0) {
      res.status(409).json({ error: "You have already locked a pick for this market" });
      return;
    }

    const latestSnapshot = await db
      .select()
      .from(futuresOddsSnapshotsTable)
      .where(eq(futuresOddsSnapshotsTable.candidateId, candidateId))
      .orderBy(desc(futuresOddsSnapshotsTable.recordedAt))
      .limit(1);

    const probAtLock = latestSnapshot.length > 0 ? latestSnapshot[0].impliedProbability : "0";

    try {
      const inserted = await db
        .insert(userFuturesPicksTable)
        .values({
          userId,
          marketId,
          candidateId,
          probAtLock,
        })
        .returning();

      res.status(201).json({
        id: inserted[0].id,
        marketId,
        candidateId,
        candidateName: candidates[0].name,
        probAtLock: Math.round(parseFloat(probAtLock)),
        lockedAt: inserted[0].lockedAt,
      });
    } catch (insertErr: unknown) {
      const pgErr = insertErr as { code?: string };
      if (pgErr?.code === "23505") {
        res.status(409).json({ error: "You have already locked a pick for this market" });
        return;
      }
      throw insertErr;
    }
  } catch (err) {
    req.log.error({ err }, "Failed to lock futures pick");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/futures/my-picks", requireAuth, async (req, res): Promise<void> => {
  try {
    const userId = req.user!.userId;

    const picks = await db
      .select()
      .from(userFuturesPicksTable)
      .where(eq(userFuturesPicksTable.userId, userId));

    if (picks.length === 0) {
      res.json([]);
      return;
    }

    const marketIds = [...new Set(picks.map((p) => p.marketId))];
    const candidateIds = [...new Set(picks.map((p) => p.candidateId))];

    const markets = await db
      .select()
      .from(futuresMarketsTable)
      .where(sql`${futuresMarketsTable.id} = ANY(ARRAY[${sql.join(marketIds.map((id) => sql`${id}`), sql`, `)}]::int[])`);

    const candidates = await db
      .select()
      .from(futuresCandidatesTable)
      .where(sql`${futuresCandidatesTable.id} = ANY(ARRAY[${sql.join(candidateIds.map((id) => sql`${id}`), sql`, `)}]::int[])`);

    const latestSnapshots = await db.execute(sql`
      SELECT DISTINCT ON (candidate_id) candidate_id, implied_probability, recorded_at
      FROM futures_odds_snapshots
      WHERE candidate_id = ANY(ARRAY[${sql.join(candidateIds.map((id) => sql`${id}`), sql`, `)}]::int[])
      ORDER BY candidate_id, recorded_at DESC
    `);

    const latestRows = ((latestSnapshots as unknown as { rows?: Array<{ candidate_id: number; implied_probability: string; recorded_at: string }> }).rows ?? latestSnapshots) as Array<{ candidate_id: number; implied_probability: string; recorded_at: string }>;
    const latestMap = new Map(latestRows.map((s) => [s.candidate_id, parseFloat(s.implied_probability)]));

    const allSnapshots = await db.execute(sql`
      SELECT candidate_id, implied_probability, recorded_at
      FROM futures_odds_snapshots
      WHERE candidate_id = ANY(ARRAY[${sql.join(candidateIds.map((id) => sql`${id}`), sql`, `)}]::int[])
      ORDER BY candidate_id, recorded_at ASC
    `);

    const allSnapshotRows = ((allSnapshots as unknown as { rows?: Array<{ candidate_id: number; implied_probability: string; recorded_at: string }> }).rows ?? allSnapshots) as Array<{ candidate_id: number; implied_probability: string; recorded_at: string }>;
    const historyMap = new Map<number, Array<{ prob: number; recordedAt: string }>>();
    for (const row of allSnapshotRows) {
      if (!historyMap.has(row.candidate_id)) historyMap.set(row.candidate_id, []);
      historyMap.get(row.candidate_id)!.push({ prob: Math.round(parseFloat(row.implied_probability)), recordedAt: row.recorded_at });
    }

    const marketMap = new Map(markets.map((m) => [m.id, m]));
    const candidateMap = new Map(candidates.map((c) => [c.id, c]));

    const result = picks.map((pick) => {
      const market = marketMap.get(pick.marketId);
      const candidate = candidateMap.get(pick.candidateId);
      const currentProb = latestMap.get(pick.candidateId) ?? parseFloat(pick.probAtLock);
      const history = historyMap.get(pick.candidateId) ?? [];

      return {
        id: pick.id,
        marketId: pick.marketId,
        marketTitle: market?.title ?? "",
        marketCategory: market?.category ?? "",
        isResolved: market?.isResolved ?? false,
        winnerCandidateId: market?.winnerCandidateId ?? null,
        candidateId: pick.candidateId,
        candidateName: candidate?.name ?? "",
        candidateTeam: candidate?.team ?? null,
        probAtLock: Math.round(parseFloat(pick.probAtLock)),
        currentProb: Math.round(currentProb),
        lockedAt: pick.lockedAt,
        history,
        isCorrect: market?.isResolved
          ? market.winnerCandidateId === pick.candidateId
          : null,
      };
    });

    res.json(result);
  } catch (err) {
    req.log.error({ err }, "Failed to get user futures picks");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/admin/futures/snapshot", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { candidate_id, implied_probability } = req.body as { candidate_id?: number; implied_probability?: number };

    if (!candidate_id || implied_probability === undefined || implied_probability === null) {
      res.status(400).json({ error: "candidate_id and implied_probability are required" });
      return;
    }

    if (implied_probability < 0 || implied_probability > 100) {
      res.status(400).json({ error: "implied_probability must be between 0 and 100" });
      return;
    }

    const candidates = await db.select().from(futuresCandidatesTable).where(eq(futuresCandidatesTable.id, candidate_id));
    if (candidates.length === 0) {
      res.status(404).json({ error: "Candidate not found" });
      return;
    }

    const inserted = await db
      .insert(futuresOddsSnapshotsTable)
      .values({
        candidateId: candidate_id,
        impliedProbability: String(implied_probability),
      })
      .returning();

    res.status(201).json({
      id: inserted[0].id,
      candidateId: candidate_id,
      impliedProbability: Math.round(implied_probability),
      recordedAt: inserted[0].recordedAt,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to insert futures snapshot");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
