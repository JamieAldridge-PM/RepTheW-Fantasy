import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  lineupsTable,
  slatesTable,
  usersTable,
  leagueMembersTable,
} from "@workspace/db";
import { eq, desc, sql, gte, lt } from "drizzle-orm";

const router: IRouter = Router();

function getWeekBounds(): { weekOf: string; weekStart: Date; weekEnd: Date } {
  const now = new Date();
  const day = now.getDay(); // 0=Sun, 1=Mon...
  const diff = now.getDate() - day + (day === 0 ? -6 : 1); // get Monday
  const monday = new Date(now);
  monday.setDate(diff);
  monday.setHours(0, 0, 0, 0);

  const weekOf = monday.toISOString().split("T")[0];
  const weekEnd = new Date(monday);
  weekEnd.setDate(weekEnd.getDate() + 7);

  return { weekOf, weekStart: monday, weekEnd };
}

router.get("/leaderboard/global", async (req, res) => {
  try {
    const limit = parseInt(req.query.limit as string) || 50;
    const { weekOf, weekStart, weekEnd } = getWeekBounds();

    // Aggregate lineup scores for slates within the current week only
    const scores = await db
      .select({
        userId: lineupsTable.userId,
        username: usersTable.username,
        totalScore: sql<string>`COALESCE(SUM(CAST(${lineupsTable.totalScore} AS NUMERIC)), 0)::text`,
      })
      .from(lineupsTable)
      .innerJoin(usersTable, eq(lineupsTable.userId, usersTable.id))
      .innerJoin(slatesTable, eq(lineupsTable.slateId, slatesTable.id))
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

router.get("/leaderboard/league/:leagueId", async (req, res) => {
  try {
    const leagueId = parseInt(req.params.leagueId);
    if (isNaN(leagueId)) {
      return res.status(400).json({ error: "Invalid league ID" });
    }

    const { weekOf, weekStart, weekEnd } = getWeekBounds();

    const scores = await db
      .select({
        userId: lineupsTable.userId,
        username: usersTable.username,
        totalScore: sql<string>`COALESCE(SUM(CAST(${lineupsTable.totalScore} AS NUMERIC)), 0)::text`,
      })
      .from(lineupsTable)
      .innerJoin(usersTable, eq(lineupsTable.userId, usersTable.id))
      .innerJoin(slatesTable, eq(lineupsTable.slateId, slatesTable.id))
      .innerJoin(
        leagueMembersTable,
        eq(lineupsTable.userId, leagueMembersTable.userId)
      )
      .where(
        sql`${leagueMembersTable.leagueId} = ${leagueId} AND ${slatesTable.gameDate} >= ${weekStart.toISOString().split("T")[0]} AND ${slatesTable.gameDate} < ${weekEnd.toISOString().split("T")[0]}`
      )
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
