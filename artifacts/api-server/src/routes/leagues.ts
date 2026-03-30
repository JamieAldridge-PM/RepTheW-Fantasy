import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  leaguesTable,
  leagueMembersTable,
  usersTable,
} from "@workspace/db";
import { eq, and, inArray } from "drizzle-orm";

function generateInviteCode(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let code = "wn-";
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

const router: IRouter = Router();

router.post("/leagues", async (req, res) => {
  try {
    const { name, userId } = req.body;

    if (!name || !userId) {
      return res.status(400).json({ error: "name and userId are required" });
    }

    let inviteCode = generateInviteCode();

    // Ensure uniqueness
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

    // Auto-add creator as member
    await db
      .insert(leagueMembersTable)
      .values({ leagueId: league[0].id, userId });

    const memberCount = 1;
    res.status(201).json({ ...league[0], memberCount });
  } catch (err) {
    req.log.error({ err }, "Failed to create league");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/leagues/mine", async (req, res) => {
  try {
    const userId = parseInt(req.query.userId as string);
    if (isNaN(userId)) {
      return res.status(400).json({ error: "userId is required" });
    }

    const memberships = await db
      .select({ leagueId: leagueMembersTable.leagueId })
      .from(leagueMembersTable)
      .where(eq(leagueMembersTable.userId, userId));

    if (memberships.length === 0) {
      return res.json([]);
    }

    const leagueIds = memberships.map((m) => m.leagueId);

    // Fetch ALL leagues the user belongs to
    const leagues = await db
      .select()
      .from(leaguesTable)
      .where(inArray(leaguesTable.id, leagueIds));

    // Get member counts for each league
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

router.post("/leagues/join/:inviteCode", async (req, res) => {
  try {
    const { inviteCode } = req.params;
    const { userId } = req.body;

    if (!userId) {
      return res.status(400).json({ error: "userId is required" });
    }

    const leagues = await db
      .select()
      .from(leaguesTable)
      .where(eq(leaguesTable.inviteCode, inviteCode));

    if (leagues.length === 0) {
      return res.status(404).json({ error: "League not found" });
    }

    const league = leagues[0];

    // Check if already a member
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
      return res.json({ ...league, memberCount: members.length });
    }

    await db.insert(leagueMembersTable).values({ leagueId: league.id, userId });

    const members = await db
      .select()
      .from(leagueMembersTable)
      .where(eq(leagueMembersTable.leagueId, league.id));

    res.json({ ...league, memberCount: members.length });
  } catch (err) {
    req.log.error({ err }, "Failed to join league");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/leagues/:leagueId", async (req, res) => {
  try {
    const leagueId = parseInt(req.params.leagueId);
    if (isNaN(leagueId)) {
      return res.status(400).json({ error: "Invalid league ID" });
    }

    const leagues = await db
      .select()
      .from(leaguesTable)
      .where(eq(leaguesTable.id, leagueId));

    if (leagues.length === 0) {
      return res.status(404).json({ error: "League not found" });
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

    res.json({
      ...leagues[0],
      members: members.map((m) => ({
        userId: m.userId,
        username: m.username,
        joinedAt: m.joinedAt,
        weeklyScore: null,
      })),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get league");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
