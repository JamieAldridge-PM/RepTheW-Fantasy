import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  lineupsTable,
  slatesTable,
  usersTable,
  leagueMembersTable,
} from "@workspace/db";
import { eq, desc, sql } from "drizzle-orm";

const router: IRouter = Router();

function getWeekOf(): string {
  const now = new Date();
  const day = now.getDay();
  const diff = now.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(now.setDate(diff));
  return monday.toISOString().split("T")[0];
}

router.get("/leaderboard/global", async (req, res) => {
  try {
    const limit = parseInt(req.query.limit as string) || 50;
    const weekOf = getWeekOf();

    // Get start and end of current week
    const weekStart = new Date(weekOf);
    const weekEnd = new Date(weekOf);
    weekEnd.setDate(weekEnd.getDate() + 7);

    // Aggregate lineup scores per user this week
    const scores = await db
      .select({
        userId: lineupsTable.userId,
        username: usersTable.username,
        totalScore: sql<string>`COALESCE(SUM(CAST(${lineupsTable.totalScore} AS NUMERIC)), 0)::text`,
      })
      .from(lineupsTable)
      .innerJoin(usersTable, eq(lineupsTable.userId, usersTable.id))
      .innerJoin(slatesTable, eq(lineupsTable.slateId, slatesTable.id))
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

router.get("/leaderboard/league/:leagueId", async (req, res) => {
  try {
    const leagueId = parseInt(req.params.leagueId);
    if (isNaN(leagueId)) {
      return res.status(400).json({ error: "Invalid league ID" });
    }

    const weekOf = getWeekOf();

    const scores = await db
      .select({
        userId: lineupsTable.userId,
        username: usersTable.username,
        totalScore: sql<string>`COALESCE(SUM(CAST(${lineupsTable.totalScore} AS NUMERIC)), 0)::text`,
      })
      .from(lineupsTable)
      .innerJoin(usersTable, eq(lineupsTable.userId, usersTable.id))
      .innerJoin(
        leagueMembersTable,
        eq(lineupsTable.userId, leagueMembersTable.userId)
      )
      .where(eq(leagueMembersTable.leagueId, leagueId))
      .groupBy(lineupsTable.userId, usersTable.username)
      .orderBy(desc(sql`SUM(CAST(${lineupsTable.totalScore} AS NUMERIC))`));

    const ranked = scores.map((entry, index) => ({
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

export default router;
