import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  lineupsTable,
  slatesTable,
  usersTable,
  leagueMembersTable,
} from "@workspace/db";
import { desc, sql, eq, and } from "drizzle-orm";
import { requireAuth } from "../lib/auth";

const router: IRouter = Router();

function getWeekBounds(): { weekOf: string; weekStart: Date; weekEnd: Date } {
  const now = new Date();
  const day = now.getDay();
  const diff = now.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(now);
  monday.setDate(diff);
  monday.setHours(0, 0, 0, 0);

  const weekOf = monday.toISOString().split("T")[0];
  const weekEnd = new Date(monday);
  weekEnd.setDate(weekEnd.getDate() + 7);

  return { weekOf, weekStart: monday, weekEnd };
}

router.get("/leaderboard/global", async (req, res): Promise<void> => {
  try {
    const limit = parseInt(req.query.limit as string) || 50;
    const { weekOf, weekStart, weekEnd } = getWeekBounds();

    const scores = await db
      .select({
        userId: lineupsTable.userId,
        username: usersTable.username,
        totalScore: sql<string>`COALESCE(SUM(CAST(${lineupsTable.totalScore} AS NUMERIC)), 0)::text`,
      })
      .from(lineupsTable)
      .innerJoin(usersTable, sql`${lineupsTable.userId} = ${usersTable.id}`)
      .innerJoin(slatesTable, sql`${lineupsTable.slateId} = ${slatesTable.id}`)
      .where(
        sql`${slatesTable.gameDate} >= ${weekStart.toISOString().split("T")[0]} AND ${slatesTable.gameDate} < ${weekEnd.toISOString().split("T")[0]}`
      )
      .groupBy(lineupsTable.userId, usersTable.username)
      .orderBy(desc(sql`SUM(CAST(${lineupsTable.totalScore} AS NUMERIC))`))
      .limit(limit);

    const ranked = scores.map((entry, index) => ({
      rank: index + 1,
      userId: entry.userId,
      username: entry.username,
      totalScore: entry.totalScore,
      weekOf,
    }));

    res.json(ranked);
  } catch (err) {
    req.log.error({ err }, "Failed to get global leaderboard");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/leaderboard/league/:leagueId", requireAuth, async (req, res): Promise<void> => {
  try {
    const leagueId = parseInt(req.params.leagueId as string);
    if (isNaN(leagueId)) {
      res.status(400).json({ error: "Invalid league ID" });
      return;
    }

    const requestingUserId = req.user!.userId;
    const membership = await db
      .select({ id: leagueMembersTable.id })
      .from(leagueMembersTable)
      .where(
        and(
          eq(leagueMembersTable.leagueId, leagueId),
          eq(leagueMembersTable.userId, requestingUserId),
          eq(leagueMembersTable.status, "active")
        )
      );
    if (membership.length === 0) {
      res.status(403).json({ error: "Not an active member of this league" });
      return;
    }

    const { weekOf, weekStart, weekEnd } = getWeekBounds();
    const weekStartStr = weekStart.toISOString().split("T")[0];
    const weekEndStr = weekEnd.toISOString().split("T")[0];

    const scores = await db.execute(sql`
      SELECT
        u.id AS "userId",
        u.username AS "username",
        COALESCE(
          SUM(CAST(l.total_score AS NUMERIC))
          FILTER (WHERE s.game_date >= ${weekStartStr} AND s.game_date < ${weekEndStr}),
          0
        )::text AS "totalScore"
      FROM league_members lm
      INNER JOIN users u ON u.id = lm.user_id
      LEFT JOIN lineups l ON l.user_id = lm.user_id
      LEFT JOIN slates s ON s.id = l.slate_id
        AND s.game_date >= ${weekStartStr}
        AND s.game_date < ${weekEndStr}
      WHERE lm.league_id = ${leagueId} AND lm.status = 'active'
      GROUP BY u.id, u.username
      ORDER BY COALESCE(SUM(CAST(l.total_score AS NUMERIC)) FILTER (WHERE s.game_date >= ${weekStartStr} AND s.game_date < ${weekEndStr}), 0) DESC
    `);

    const rows = (scores as unknown as { rows: Array<{ userId: number; username: string; totalScore: string }> }).rows ?? scores;
    const ranked = (rows as Array<{ userId: number; username: string; totalScore: string }>).map((entry, index) => ({
      rank: index + 1,
      userId: entry.userId,
      username: entry.username,
      totalScore: entry.totalScore,
      weekOf,
    }));

    res.json(ranked);
  } catch (err) {
    req.log.error({ err }, "Failed to get league leaderboard");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/leaderboard/profile/:userId", async (req, res): Promise<void> => {
  try {
    const userId = parseInt(req.params.userId);
    if (isNaN(userId)) {
      res.status(400).json({ error: "Invalid user ID" });
      return;
    }

    const allTimeRanks = await db.execute(sql`
      SELECT user_id, username,
        RANK() OVER (ORDER BY total_score DESC) AS rank
      FROM (
        SELECT l.user_id, u.username,
          COALESCE(SUM(CAST(l.total_score AS NUMERIC)), 0) AS total_score
        FROM lineups l
        INNER JOIN users u ON u.id = l.user_id
        GROUP BY l.user_id, u.username
      ) sub
    `);

    const allTimeRows = ((allTimeRanks as unknown as { rows?: Array<{ user_id: number; username: string; rank: string }> }).rows ?? allTimeRanks) as Array<{ user_id: number; username: string; rank: string }>;
    const userRow = allTimeRows.find((r) => r.user_id === userId);

    const allTimeRank = userRow ? parseInt(userRow.rank) : null;
    const totalUsers = allTimeRows.length;

    const leagueMemberships = await db
      .select({ leagueId: leagueMembersTable.leagueId })
      .from(leagueMembersTable)
      .where(
        and(
          eq(leagueMembersTable.userId, userId),
          eq(leagueMembersTable.status, "active")
        )
      );

    let leagueWins = 0;
    let leagueLosses = 0;

    if (leagueMemberships.length > 0) {
      for (const { leagueId } of leagueMemberships) {
        const leagueScores = await db.execute(sql`
          SELECT
            u.id AS user_id,
            COALESCE(SUM(CAST(l.total_score AS NUMERIC)), 0) AS total_score
          FROM league_members lm
          INNER JOIN users u ON u.id = lm.user_id
          LEFT JOIN lineups l ON l.user_id = lm.user_id
          WHERE lm.league_id = ${leagueId} AND lm.status = 'active'
          GROUP BY u.id
          ORDER BY total_score DESC
        `);

        const rows = ((leagueScores as unknown as { rows?: Array<{ user_id: number; total_score: string }> }).rows ?? leagueScores) as Array<{ user_id: number; total_score: string }>;
        if (rows.length > 1) {
          const myScore = rows.find((r) => r.user_id === userId);
          const myScoreVal = parseFloat(myScore?.total_score ?? "0");
          const othersBeaten = rows.filter((r) => r.user_id !== userId && parseFloat(r.total_score) < myScoreVal).length;
          const othersAhead = rows.filter((r) => r.user_id !== userId && parseFloat(r.total_score) >= myScoreVal).length;
          leagueWins += othersBeaten;
          leagueLosses += othersAhead;
        }
      }
    }

    res.json({
      userId,
      allTimeRank,
      totalUsers,
      leagueWins,
      leagueLosses,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get profile stats");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
