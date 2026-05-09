import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  leaguesTable,
  leagueMembersTable,
  usersTable,
  lineupsTable,
  slatesTable,
  lineupPicksTable,
  playersTable,
  gamesTable,
} from "@workspace/db";
import { eq, and, inArray, sql } from "drizzle-orm";
import {
  generateAndStoreSchedule,
  handleMemberLeave,
} from "../lib/roundRobinScheduler";
import { requireAuth } from "../lib/auth";

function generateInviteCode(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let code = "wn-";
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

const router: IRouter = Router();

router.post("/leagues", async (req, res): Promise<void> => {
  try {
    const { name, userId } = req.body;

    if (!name || !userId) {
      res.status(400).json({ error: "name and userId are required" });
      return;
    }

    let inviteCode = generateInviteCode();

    let attempts = 0;
    while (attempts < 5) {
      const existing = await db
        .select()
        .from(leaguesTable)
        .where(eq(leaguesTable.inviteCode, inviteCode));
      if (existing.length === 0) break;
      inviteCode = generateInviteCode();
      attempts++;
    }

    const league = await db
      .insert(leaguesTable)
      .values({ name, createdBy: userId, inviteCode })
      .returning();

    await db
      .insert(leagueMembersTable)
      .values({ leagueId: league[0].id, userId });

    // Single-member league — no matchups to schedule yet. This is a no-op
    // (generateAndStoreSchedule returns early for < 2 members) but we call it
    // so the schedule table is in a clean state for this league.
    await generateAndStoreSchedule(league[0].id, [userId]);

    const memberCount = 1;
    res.status(201).json({ ...league[0], memberCount });
  } catch (err) {
    req.log.error({ err }, "Failed to create league");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/leagues/mine", async (req, res): Promise<void> => {
  try {
    const userId = parseInt(req.query.userId as string);
    if (isNaN(userId)) {
      res.status(400).json({ error: "userId is required" });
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

    const leagues = await db
      .select()
      .from(leaguesTable)
      .where(inArray(leaguesTable.id, leagueIds));

    const memberCounts = await db
      .select({ leagueId: leagueMembersTable.leagueId })
      .from(leagueMembersTable)
      .where(inArray(leagueMembersTable.leagueId, leagueIds));

    const countMap = new Map<number, number>();
    for (const m of memberCounts) {
      countMap.set(m.leagueId, (countMap.get(m.leagueId) ?? 0) + 1);
    }

    res.json(leagues.map((l) => ({ ...l, memberCount: countMap.get(l.id) ?? 1 })));
  } catch (err) {
    req.log.error({ err }, "Failed to get leagues");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/leagues/join/:inviteCode", async (req, res): Promise<void> => {
  try {
    const { inviteCode } = req.params;
    const { userId } = req.body;

    if (!userId) {
      res.status(400).json({ error: "userId is required" });
      return;
    }

    const leagues = await db
      .select()
      .from(leaguesTable)
      .where(eq(leaguesTable.inviteCode, inviteCode));

    if (leagues.length === 0) {
      res.status(404).json({ error: "League not found" });
      return;
    }

    const league = leagues[0];

    const existing = await db
      .select()
      .from(leagueMembersTable)
      .where(
        and(
          eq(leagueMembersTable.leagueId, league.id),
          eq(leagueMembersTable.userId, userId)
        )
      );

    if (existing.length > 0) {
      const members = await db
        .select()
        .from(leagueMembersTable)
        .where(eq(leagueMembersTable.leagueId, league.id));
      res.json({ ...league, memberCount: members.length });
      return;
    }

    await db.insert(leagueMembersTable).values({ leagueId: league.id, userId });

    const members = await db
      .select()
      .from(leagueMembersTable)
      .where(eq(leagueMembersTable.leagueId, league.id));

    const memberIds = members.map((m) => m.userId);

    // Regenerate the full schedule with the updated roster. Awaited so the
    // response is only sent after the schedule is in a consistent state.
    await generateAndStoreSchedule(league.id, memberIds);

    res.json({ ...league, memberCount: members.length });
  } catch (err) {
    req.log.error({ err }, "Failed to join league");
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * Remove a member from a league.
 * Requires a valid Bearer JWT — the authenticated user must be either the
 * member being removed (self-removal) or the league creator.
 */
router.delete("/leagues/:leagueId/members/:userId", requireAuth, async (req, res): Promise<void> => {
  try {
    const leagueId = parseInt(req.params.leagueId as string);
    const userId = parseInt(req.params.userId as string);

    if (isNaN(leagueId) || isNaN(userId)) {
      res.status(400).json({ error: "Invalid leagueId or userId" });
      return;
    }

    // Identity comes from the verified JWT, not the request body
    const requestingUserId = req.user!.userId;

    // Load the league to check ownership
    const leagueRows = await db
      .select()
      .from(leaguesTable)
      .where(eq(leaguesTable.id, leagueId));

    if (leagueRows.length === 0) {
      res.status(404).json({ error: "League not found" });
      return;
    }

    const league = leagueRows[0];

    // Authorization: requester must be the user being removed or the league creator
    const isSelf = requestingUserId === userId;
    const isOwner = requestingUserId === league.createdBy;
    if (!isSelf && !isOwner) {
      res.status(403).json({ error: "Not authorised to remove this member" });
      return;
    }

    const membersBefore = await db
      .select()
      .from(leagueMembersTable)
      .where(eq(leagueMembersTable.leagueId, leagueId));

    const isMember = membersBefore.some((m) => m.userId === userId);
    if (!isMember) {
      res.status(404).json({ error: "User is not a member of this league" });
      return;
    }

    await db
      .delete(leagueMembersTable)
      .where(
        and(
          eq(leagueMembersTable.leagueId, leagueId),
          eq(leagueMembersTable.userId, userId)
        )
      );

    const remainingMemberIds = membersBefore
      .filter((m) => m.userId !== userId)
      .map((m) => m.userId);

    // Void or regenerate unplayed rounds. Awaited so response is only sent
    // after schedule is in a consistent state.
    await handleMemberLeave(leagueId, userId, remainingMemberIds);

    res.json({ leagueId, userId, remainingMembers: remainingMemberIds.length });
  } catch (err) {
    req.log.error({ err }, "Failed to remove league member");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/leagues/:leagueId/picks", async (req, res): Promise<void> => {
  try {
    const leagueId = parseInt(req.params.leagueId);
    if (isNaN(leagueId)) {
      res.status(400).json({ error: "Invalid league ID" });
      return;
    }

    const requestingUserId = parseInt(req.query.userId as string);
    if (isNaN(requestingUserId)) {
      res.status(403).json({ error: "userId is required to view league picks" });
      return;
    }
    const membership = await db
      .select({ id: leagueMembersTable.id })
      .from(leagueMembersTable)
      .where(
        and(
          eq(leagueMembersTable.leagueId, leagueId),
          eq(leagueMembersTable.userId, requestingUserId)
        )
      );
    if (membership.length === 0) {
      res.status(403).json({ error: "Not a member of this league" });
      return;
    }

    const date = (req.query.date as string) || new Date().toISOString().split("T")[0];

    const slate = await db
      .select()
      .from(slatesTable)
      .where(eq(slatesTable.gameDate, date));

    if (slate.length === 0) {
      res.json({ date, locked: false, members: [] });
      return;
    }

    const slateId = slate[0].id;
    const gameIds = (slate[0].gameIds ?? []) as number[];

    const now = new Date();
    let locked = false;

    if (gameIds.length > 0) {
      const slateGameRows = await db
        .select({ status: gamesTable.status, tipOffAt: gamesTable.tipOffAt })
        .from(gamesTable)
        .where(inArray(gamesTable.id, gameIds));
      locked = slateGameRows.some(
        (g) => g.status !== "scheduled" || (g.tipOffAt && new Date(g.tipOffAt) <= now)
      );
    }

    const members = await db
      .select({
        userId: leagueMembersTable.userId,
        username: usersTable.username,
      })
      .from(leagueMembersTable)
      .innerJoin(usersTable, eq(leagueMembersTable.userId, usersTable.id))
      .where(eq(leagueMembersTable.leagueId, leagueId));

    if (members.length === 0) {
      res.json({ date, locked, members: [] });
      return;
    }

    const memberIds = members.map((m) => m.userId);

    const lineups = await db
      .select()
      .from(lineupsTable)
      .where(and(eq(lineupsTable.slateId, slateId), inArray(lineupsTable.userId, memberIds)));

    const lineupIds = lineups.map((l) => l.id);

    let picks: Array<{
      lineupId: number;
      playerId: number;
      positionSlot: string;
      fantasyScore: string | null;
      playerName: string;
      playerTeam: string;
    }> = [];

    if (locked && lineupIds.length > 0) {
      picks = await db
        .select({
          lineupId: lineupPicksTable.lineupId,
          playerId: lineupPicksTable.playerId,
          positionSlot: lineupPicksTable.positionSlot,
          fantasyScore: lineupPicksTable.fantasyScore,
          playerName: playersTable.name,
          playerTeam: playersTable.team,
        })
        .from(lineupPicksTable)
        .innerJoin(playersTable, eq(lineupPicksTable.playerId, playersTable.id))
        .where(inArray(lineupPicksTable.lineupId, lineupIds));
    }

    const lineupMap = new Map(lineups.map((l) => [l.userId, l]));
    const picksByLineup = new Map<number, typeof picks>();
    for (const p of picks) {
      const existing = picksByLineup.get(p.lineupId) ?? [];
      existing.push(p);
      picksByLineup.set(p.lineupId, existing);
    }

    const result = members.map((m) => {
      const lineup = lineupMap.get(m.userId);
      const memberPicks = lineup ? (picksByLineup.get(lineup.id) ?? []) : [];
      return {
        userId: m.userId,
        username: m.username,
        totalScore: lineup?.totalScore ?? null,
        picks: locked ? memberPicks.map((p) => ({
          playerId: p.playerId,
          playerName: p.playerName,
          playerTeam: p.playerTeam,
          positionSlot: p.positionSlot,
          fantasyScore: p.fantasyScore,
        })) : [],
      };
    });

    res.json({ date, locked, members: result });
  } catch (err) {
    req.log.error({ err }, "Failed to get league day picks");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/leagues/:leagueId", async (req, res): Promise<void> => {
  try {
    const leagueId = parseInt(req.params.leagueId);
    if (isNaN(leagueId)) {
      res.status(400).json({ error: "Invalid league ID" });
      return;
    }

    const leagues = await db
      .select()
      .from(leaguesTable)
      .where(eq(leaguesTable.id, leagueId));

    if (leagues.length === 0) {
      res.status(404).json({ error: "League not found" });
      return;
    }

    const members = await db
      .select({
        userId: leagueMembersTable.userId,
        joinedAt: leagueMembersTable.joinedAt,
        username: usersTable.username,
      })
      .from(leagueMembersTable)
      .innerJoin(usersTable, eq(leagueMembersTable.userId, usersTable.id))
      .where(eq(leagueMembersTable.leagueId, leagueId));

    const now = new Date();
    const day = now.getDay();
    const diff = now.getDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(now);
    monday.setDate(diff);
    monday.setHours(0, 0, 0, 0);
    const weekEnd = new Date(monday);
    weekEnd.setDate(weekEnd.getDate() + 7);

    const memberIds = members.map((m) => m.userId);
    let weeklyScoreMap = new Map<number, string>();

    if (memberIds.length > 0) {
      const scores = await db
        .select({
          userId: lineupsTable.userId,
          totalScore: sql<string>`COALESCE(SUM(CAST(${lineupsTable.totalScore} AS NUMERIC)), 0)::text`,
        })
        .from(lineupsTable)
        .innerJoin(slatesTable, sql`${lineupsTable.slateId} = ${slatesTable.id}`)
        .where(
          sql`${lineupsTable.userId} IN (${sql.join(memberIds.map((id) => sql`${id}`), sql`, `)}) AND ${slatesTable.gameDate} >= ${monday.toISOString().split("T")[0]} AND ${slatesTable.gameDate} < ${weekEnd.toISOString().split("T")[0]}`
        )
        .groupBy(lineupsTable.userId);

      for (const s of scores) {
        weeklyScoreMap.set(s.userId, s.totalScore);
      }
    }

    res.json({
      ...leagues[0],
      members: members.map((m) => ({
        userId: m.userId,
        username: m.username,
        joinedAt: m.joinedAt,
        weeklyScore: weeklyScoreMap.get(m.userId) ?? null,
      })),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get league");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
