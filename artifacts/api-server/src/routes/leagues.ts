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
  leagueMatchupSchedulesTable,
  leagueStandingsTable,
  h2hResultsTable,
  gameSessionsTable,
} from "@workspace/db";
import { eq, and, inArray, or, sql, desc } from "drizzle-orm";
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

router.post("/leagues", requireAuth, async (req, res): Promise<void> => {
  try {
    const { name } = req.body;
    const userId = req.user!.userId;

    if (!name) {
      res.status(400).json({ error: "name is required" });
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

router.get("/leagues/mine", requireAuth, async (req, res): Promise<void> => {
  try {
    const userId = req.user!.userId;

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

    // Count only active members for the member count badge
    const memberCounts = await db
      .select({ leagueId: leagueMembersTable.leagueId })
      .from(leagueMembersTable)
      .where(
        and(
          inArray(leagueMembersTable.leagueId, leagueIds),
          eq(leagueMembersTable.status, "active")
        )
      );

    const countMap = new Map<number, number>();
    for (const m of memberCounts) {
      countMap.set(m.leagueId, (countMap.get(m.leagueId) ?? 0) + 1);
    }

    // Include user's own status in each league (so pending users can see their status)
    const myMemberships = await db
      .select({ leagueId: leagueMembersTable.leagueId, status: leagueMembersTable.status })
      .from(leagueMembersTable)
      .where(
        and(
          inArray(leagueMembersTable.leagueId, leagueIds),
          eq(leagueMembersTable.userId, userId)
        )
      );
    const myStatusMap = new Map(myMemberships.map((m) => [m.leagueId, m.status]));

    res.json(leagues.map((l) => ({
      ...l,
      memberCount: countMap.get(l.id) ?? 1,
      myStatus: myStatusMap.get(l.id) ?? "active",
    })));
  } catch (err) {
    req.log.error({ err }, "Failed to get leagues");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/leagues/join/:inviteCode", requireAuth, async (req, res): Promise<void> => {
  try {
    const { inviteCode } = req.params;
    const userId = req.user!.userId;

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
        .where(
          and(
            eq(leagueMembersTable.leagueId, league.id),
            eq(leagueMembersTable.status, "active")
          )
        );
      res.json({ ...league, memberCount: members.length, status: existing[0].status });
      return;
    }

    // New joins are pending until the creator approves them.
    // The creator joining their own league is immediately active (done at creation time).
    await db.insert(leagueMembersTable).values({
      leagueId: league.id,
      userId,
      status: "pending",
    });

    const activeMembers = await db
      .select()
      .from(leagueMembersTable)
      .where(
        and(
          eq(leagueMembersTable.leagueId, league.id),
          eq(leagueMembersTable.status, "active")
        )
      );

    res.json({ ...league, memberCount: activeMembers.length, status: "pending" });
  } catch (err) {
    req.log.error({ err }, "Failed to join league");
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * Approve a pending league member.
 * Only the league creator can approve members.
 */
router.post("/leagues/:leagueId/members/:userId/approve", requireAuth, async (req, res): Promise<void> => {
  try {
    const leagueId = parseInt(req.params.leagueId as string);
    const userId = parseInt(req.params.userId as string);

    if (isNaN(leagueId) || isNaN(userId)) {
      res.status(400).json({ error: "Invalid leagueId or userId" });
      return;
    }

    const requestingUserId = req.user!.userId;

    const leagueRows = await db
      .select()
      .from(leaguesTable)
      .where(eq(leaguesTable.id, leagueId));

    if (leagueRows.length === 0) {
      res.status(404).json({ error: "League not found" });
      return;
    }

    const league = leagueRows[0];

    if (requestingUserId !== league.createdBy) {
      res.status(403).json({ error: "Only the league creator can approve members" });
      return;
    }

    const memberRows = await db
      .select()
      .from(leagueMembersTable)
      .where(
        and(
          eq(leagueMembersTable.leagueId, leagueId),
          eq(leagueMembersTable.userId, userId)
        )
      );

    if (memberRows.length === 0) {
      res.status(404).json({ error: "User is not a member of this league" });
      return;
    }

    if (memberRows[0].status === "active") {
      res.json({ leagueId, userId, status: "active" });
      return;
    }

    await db
      .update(leagueMembersTable)
      .set({ status: "active" })
      .where(
        and(
          eq(leagueMembersTable.leagueId, leagueId),
          eq(leagueMembersTable.userId, userId)
        )
      );

    // Now regenerate schedule with all active members including the newly approved one
    const activeMembers = await db
      .select({ userId: leagueMembersTable.userId })
      .from(leagueMembersTable)
      .where(
        and(
          eq(leagueMembersTable.leagueId, leagueId),
          eq(leagueMembersTable.status, "active")
        )
      );

    await generateAndStoreSchedule(leagueId, activeMembers.map((m) => m.userId));

    res.json({ leagueId, userId, status: "active" });
  } catch (err) {
    req.log.error({ err }, "Failed to approve league member");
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

    // Prevent the league creator from removing themselves — that would orphan the league
    if (isSelf && isOwner) {
      res.status(403).json({ error: "League creator cannot remove themselves. Transfer ownership first or delete the league." });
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

    const removedMember = membersBefore.find((m) => m.userId === userId)!;
    const removedWasActive = removedMember.status === "active";

    await db
      .delete(leagueMembersTable)
      .where(
        and(
          eq(leagueMembersTable.leagueId, leagueId),
          eq(leagueMembersTable.userId, userId)
        )
      );

    // Only active members participate in round-robin schedules.
    // If the removed user was pending (never scheduled), skip schedule mutation
    // entirely — dismissing a pending request must not reshuffle active matchups.
    const remainingActiveIds = membersBefore
      .filter((m) => m.userId !== userId && m.status === "active")
      .map((m) => m.userId);

    if (removedWasActive) {
      // Void or regenerate unplayed rounds. Awaited so response is only sent
      // after schedule is in a consistent state.
      await handleMemberLeave(leagueId, userId, remainingActiveIds);
    }

    res.json({ leagueId, userId, remainingMembers: remainingActiveIds.length });
  } catch (err) {
    req.log.error({ err }, "Failed to remove league member");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/leagues/:leagueId/picks", requireAuth, async (req, res): Promise<void> => {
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
      .where(and(eq(leagueMembersTable.leagueId, leagueId), eq(leagueMembersTable.status, "active")));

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

router.get("/leagues/:leagueId/matchup/current", requireAuth, async (req, res): Promise<void> => {
  try {
    const leagueId = parseInt(req.params.leagueId as string);
    const userId = req.user!.userId;

    if (isNaN(leagueId)) {
      res.status(400).json({ error: "Invalid leagueId" });
      return;
    }

    // Verify membership (only active members can access matchup)
    const membership = await db
      .select({ id: leagueMembersTable.id })
      .from(leagueMembersTable)
      .where(and(eq(leagueMembersTable.leagueId, leagueId), eq(leagueMembersTable.userId, userId), eq(leagueMembersTable.status, "active")));
    if (membership.length === 0) {
      res.status(403).json({ error: "Not a member of this league" });
      return;
    }

    // Get all schedule rows for this user, ordered by roundNumber
    const scheduleRows = await db
      .select()
      .from(leagueMatchupSchedulesTable)
      .where(
        and(
          eq(leagueMatchupSchedulesTable.leagueId, leagueId),
          or(
            eq(leagueMatchupSchedulesTable.userAId, userId),
            eq(leagueMatchupSchedulesTable.userBId, userId),
            eq(leagueMatchupSchedulesTable.byeUserId, userId)
          )
        )
      )
      .orderBy(leagueMatchupSchedulesTable.roundNumber);

    // No schedule yet — season hasn't started
    if (scheduleRows.length === 0) {
      res.json({
        roundNumber: 0,
        state: "no_matchup",
        result: null,
        myScore: null,
        opponentScore: null,
        opponent: null,
        isForfeit: null,
        slateIsLive: null,
      });
      return;
    }

    // Priority 1: Unplayed round with a slate assigned (actively in-progress)
    const activeRound = scheduleRows.find((r) => !r.isPlayed && r.slateId);
    // Priority 2: Most recently played round (just resolved — surface the result)
    const lastPlayedRow = scheduleRows.filter((r) => r.isPlayed).pop();
    // Priority 3: First upcoming unplayed round (no slate assigned yet)
    const nextUpcoming = scheduleRows.find((r) => !r.isPlayed && !r.slateId);
    const currentRow = activeRound ?? lastPlayedRow ?? nextUpcoming;

    if (!currentRow) {
      res.json({
        roundNumber: 0,
        state: "no_matchup",
        result: null,
        myScore: null,
        opponentScore: null,
        opponent: null,
        isForfeit: null,
        slateIsLive: null,
      });
      return;
    }

    // Bye case
    if (currentRow.byeUserId === userId) {
      res.json({
        roundNumber: currentRow.roundNumber,
        state: currentRow.isPlayed ? "final" : "bye",
        result: "bye",
        myScore: null,
        opponentScore: null,
        opponent: null,
        isForfeit: false,
        slateIsLive: null,
      });
      return;
    }

    // Get opponent
    const opponentId = currentRow.userAId === userId ? currentRow.userBId : currentRow.userAId;
    if (!opponentId) {
      res.json({
        roundNumber: currentRow.roundNumber,
        state: "no_matchup",
        result: null,
        myScore: null,
        opponentScore: null,
        opponent: null,
        isForfeit: null,
        slateIsLive: null,
      });
      return;
    }

    const opponentRows = await db
      .select({ id: usersTable.id, username: usersTable.username })
      .from(usersTable)
      .where(eq(usersTable.id, opponentId));
    const opponent = opponentRows[0];

    // Helper: fetch per-player picks for a lineup
    async function fetchPicksForLineup(lineupId: number) {
      const picks = await db
        .select({
          playerId: lineupPicksTable.playerId,
          playerName: playersTable.name,
          playerTeam: playersTable.team,
          positionSlot: lineupPicksTable.positionSlot,
          fantasyScore: lineupPicksTable.fantasyScore,
        })
        .from(lineupPicksTable)
        .innerJoin(playersTable, eq(lineupPicksTable.playerId, playersTable.id))
        .where(eq(lineupPicksTable.lineupId, lineupId));
      return picks.map((p) => ({
        playerId: p.playerId,
        playerName: p.playerName,
        playerTeam: p.playerTeam,
        positionSlot: p.positionSlot,
        fantasyScore: p.fantasyScore !== null ? parseFloat(p.fantasyScore) : null,
      }));
    }

    // Final: look up h2h_result via game_session
    if (currentRow.isPlayed && currentRow.slateId) {
      const sessions = await db
        .select()
        .from(gameSessionsTable)
        .where(
          and(
            eq(gameSessionsTable.slateId, currentRow.slateId),
            eq(gameSessionsTable.leagueId, leagueId)
          )
        );

      let result: string = "loss";
      let myScore: string | null = null;
      let oppScore: string | null = null;
      let isForfeit = false;

      for (const session of sessions) {
        // Fetch ALL h2h rows for this session without a userId filter.
        // The schedule row already ensures the user is involved in this matchup,
        // and we need to capture null/null rows for the double_no_show state
        // (winnerUserId IS NULL AND loserUserId IS NULL rows are invisible to
        // a userId equality filter).
        const h2hRows = await db
          .select()
          .from(h2hResultsTable)
          .where(eq(h2hResultsTable.sessionId, session.id));

        if (h2hRows.length > 0) {
          const h2h = h2hRows[0];
          isForfeit = h2h.isForfeit;
          const iWon = h2h.winnerUserId === userId;

          if (h2h.winnerUserId === null && h2h.loserUserId === null) {
            result = "double_no_show";
            myScore = null;
            oppScore = null;
          } else if (isForfeit) {
            result = iWon ? "forfeit_win" : "loss";
            myScore = iWon ? (h2h.winnerScore ?? null) : (h2h.loserScore ?? null);
            oppScore = iWon ? (h2h.loserScore ?? null) : (h2h.winnerScore ?? null);
          } else {
            result = iWon ? "win" : "loss";
            myScore = iWon ? (h2h.winnerScore ?? null) : (h2h.loserScore ?? null);
            oppScore = iWon ? (h2h.loserScore ?? null) : (h2h.winnerScore ?? null);
          }
          break;
        }
      }

      // Fetch per-player picks for both sides (always available for final)
      const [myFinalLineup] = await db
        .select({ id: lineupsTable.id })
        .from(lineupsTable)
        .where(and(eq(lineupsTable.slateId, currentRow.slateId), eq(lineupsTable.userId, userId)));
      const [oppFinalLineup] = await db
        .select({ id: lineupsTable.id })
        .from(lineupsTable)
        .where(and(eq(lineupsTable.slateId, currentRow.slateId), eq(lineupsTable.userId, opponentId)));
      const [myFinalPicks, oppFinalPicks] = await Promise.all([
        myFinalLineup ? fetchPicksForLineup(myFinalLineup.id) : Promise.resolve(null),
        oppFinalLineup ? fetchPicksForLineup(oppFinalLineup.id) : Promise.resolve(null),
      ]);

      res.json({
        roundNumber: currentRow.roundNumber,
        state: "final",
        result,
        myScore: myScore !== null ? parseFloat(myScore) : null,
        opponentScore: oppScore !== null ? parseFloat(oppScore) : null,
        opponent: opponent ? { userId: opponent.id, username: opponent.username } : null,
        isForfeit,
        slateIsLive: false,
        myPicks: myFinalPicks,
        opponentPicks: oppFinalPicks,
      });
      return;
    }

    // Unplayed with a slate assigned — check lineup existence and live status
    if (currentRow.slateId) {
      const slateGames = await db
        .select({ status: gamesTable.status })
        .from(gamesTable)
        .innerJoin(slatesTable, eq(slatesTable.id, currentRow.slateId!))
        .where(sql`${gamesTable.id} = ANY(${slatesTable.gameIds})`);

      const slateIsLive = slateGames.some((g) => g.status === "live");

      const [myLineup] = await db
        .select({ id: lineupsTable.id, totalScore: lineupsTable.totalScore })
        .from(lineupsTable)
        .where(and(eq(lineupsTable.slateId, currentRow.slateId!), eq(lineupsTable.userId, userId)));

      const [oppLineup] = await db
        .select({ id: lineupsTable.id, totalScore: lineupsTable.totalScore })
        .from(lineupsTable)
        .where(and(eq(lineupsTable.slateId, currentRow.slateId!), eq(lineupsTable.userId, opponentId)));

      // User hasn't submitted a lineup — show not_entered state
      if (!myLineup) {
        res.json({
          roundNumber: currentRow.roundNumber,
          state: "not_entered",
          result: null,
          myScore: null,
          opponentScore: null,
          opponent: opponent ? { userId: opponent.id, username: opponent.username } : null,
          isForfeit: null,
          slateIsLive,
          myPicks: null,
          opponentPicks: null,
        });
        return;
      }

      // Only show scores once at least one game has started (live or final)
      // Before games start, totalScore is 0 (uninitialised) — show null/"—" instead
      const slateHasScoring = slateGames.some((g) => g.status === "live" || g.status === "final");
      const myScoreVal = slateHasScoring && myLineup.totalScore != null
        ? parseFloat(myLineup.totalScore) : null;
      const oppScoreVal = slateHasScoring && oppLineup?.totalScore != null
        ? parseFloat(oppLineup.totalScore) : null;

      // Fetch per-player picks for both sides once the slate has started scoring
      const [myLivePicks, oppLivePicks] = slateHasScoring
        ? await Promise.all([
            fetchPicksForLineup(myLineup.id),
            oppLineup ? fetchPicksForLineup(oppLineup.id) : Promise.resolve(null),
          ])
        : [null, null];

      res.json({
        roundNumber: currentRow.roundNumber,
        state: "live",
        result: null,
        myScore: myScoreVal,
        opponentScore: oppScoreVal,
        opponent: opponent ? { userId: opponent.id, username: opponent.username } : null,
        isForfeit: null,
        slateIsLive,
        myPicks: myLivePicks,
        opponentPicks: oppLivePicks,
      });
      return;
    }

    // Unplayed with no slate = upcoming/entering
    res.json({
      roundNumber: currentRow.roundNumber,
      state: "entering",
      result: null,
      myScore: null,
      opponentScore: null,
      opponent: opponent ? { userId: opponent.id, username: opponent.username } : null,
      isForfeit: null,
      slateIsLive: null,
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get current matchup");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/leagues/:leagueId/standings", requireAuth, async (req, res): Promise<void> => {
  try {
    const leagueId = parseInt(req.params.leagueId as string);
    const userId = req.user!.userId;

    if (isNaN(leagueId)) {
      res.status(400).json({ error: "Invalid leagueId" });
      return;
    }

    // Verify membership (only active members can access standings)
    const membership = await db
      .select({ id: leagueMembersTable.id })
      .from(leagueMembersTable)
      .where(and(eq(leagueMembersTable.leagueId, leagueId), eq(leagueMembersTable.userId, userId), eq(leagueMembersTable.status, "active")));
    if (membership.length === 0) {
      res.status(403).json({ error: "Not a member of this league" });
      return;
    }

    // Get all active league members for standings
    const members = await db
      .select({
        userId: leagueMembersTable.userId,
        username: usersTable.username,
      })
      .from(leagueMembersTable)
      .innerJoin(usersTable, eq(leagueMembersTable.userId, usersTable.id))
      .where(and(eq(leagueMembersTable.leagueId, leagueId), eq(leagueMembersTable.status, "active")));

    if (members.length === 0) {
      res.json([]);
      return;
    }

    const memberIds = members.map((m) => m.userId);

    // Get standings rows
    const standingRows = await db
      .select()
      .from(leagueStandingsTable)
      .where(
        and(
          eq(leagueStandingsTable.leagueId, leagueId),
          inArray(leagueStandingsTable.userId, memberIds)
        )
      );

    const standingMap = new Map(standingRows.map((s) => [s.userId, s]));

    // Build result — include all members even if they have no standing row yet
    const result = members
      .map((m) => {
        const standing = standingMap.get(m.userId);
        return {
          userId: m.userId,
          username: m.username,
          wins: standing?.wins ?? 0,
          losses: standing?.losses ?? 0,
          byes: standing?.byes ?? 0,
          forfeitsReceived: standing?.forfeitsReceived ?? 0,
          totalScore: standing?.totalScore ?? "0",
          currentStreak: standing?.currentStreak ?? 0,
        };
      })
      .sort((a, b) => {
        if (b.wins !== a.wins) return b.wins - a.wins;
        return parseFloat(b.totalScore) - parseFloat(a.totalScore);
      });

    res.json(result);
  } catch (err) {
    req.log.error({ err }, "Failed to get league standings");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/leagues/:leagueId/results", requireAuth, async (req, res): Promise<void> => {
  try {
    const leagueId = parseInt(req.params.leagueId as string);
    const userId = req.user!.userId;

    if (isNaN(leagueId)) {
      res.status(400).json({ error: "Invalid leagueId" });
      return;
    }

    // Verify membership (only active members can access results)
    const membership = await db
      .select({ id: leagueMembersTable.id })
      .from(leagueMembersTable)
      .where(and(eq(leagueMembersTable.leagueId, leagueId), eq(leagueMembersTable.userId, userId), eq(leagueMembersTable.status, "active")));
    if (membership.length === 0) {
      res.status(403).json({ error: "Not a member of this league" });
      return;
    }

    // Get all played schedule rows for this user
    const playedRows = await db
      .select()
      .from(leagueMatchupSchedulesTable)
      .where(
        and(
          eq(leagueMatchupSchedulesTable.leagueId, leagueId),
          eq(leagueMatchupSchedulesTable.isPlayed, true),
          or(
            eq(leagueMatchupSchedulesTable.userAId, userId),
            eq(leagueMatchupSchedulesTable.userBId, userId),
            eq(leagueMatchupSchedulesTable.byeUserId, userId)
          )
        )
      )
      .orderBy(desc(leagueMatchupSchedulesTable.roundNumber));

    if (playedRows.length === 0) {
      res.json([]);
      return;
    }

    // Collect opponent user IDs to fetch names
    const opponentIds = playedRows
      .map((r) => (r.byeUserId === userId ? null : r.userAId === userId ? r.userBId : r.userAId))
      .filter((id): id is number => id !== null);

    const opponentRows =
      opponentIds.length > 0
        ? await db
            .select({ id: usersTable.id, username: usersTable.username })
            .from(usersTable)
            .where(inArray(usersTable.id, opponentIds))
        : [];

    const opponentMap = new Map(opponentRows.map((o) => [o.id, o.username]));

    // Collect slate IDs to fetch dates and sessions
    const slateIds = playedRows
      .map((r) => r.slateId)
      .filter((id): id is number => id !== null);

    const slateRows =
      slateIds.length > 0
        ? await db
            .select({ id: slatesTable.id, gameDate: slatesTable.gameDate })
            .from(slatesTable)
            .where(inArray(slatesTable.id, slateIds))
        : [];
    const slateMap = new Map(slateRows.map((s) => [s.id, s.gameDate]));

    // Fetch game sessions for these slates + this league
    const sessionRows =
      slateIds.length > 0
        ? await db
            .select()
            .from(gameSessionsTable)
            .where(
              and(
                eq(gameSessionsTable.leagueId, leagueId),
                inArray(gameSessionsTable.slateId, slateIds)
              )
            )
        : [];
    const sessionBySlate = new Map(sessionRows.map((s) => [s.slateId, s]));

    // Fetch h2h results for all relevant sessions.
    // No userId filter — the sessions are already scoped to this user's
    // schedule rows, and we need null/null rows for double_no_show detection.
    const sessionIds = sessionRows.map((s) => s.id);
    const h2hRows =
      sessionIds.length > 0
        ? await db
            .select()
            .from(h2hResultsTable)
            .where(inArray(h2hResultsTable.sessionId, sessionIds))
        : [];
    const h2hBySession = new Map(h2hRows.map((h) => [h.sessionId, h]));

    const results = playedRows.map((row) => {
      // Bye
      if (row.byeUserId === userId) {
        return {
          roundNumber: row.roundNumber,
          slateDate: row.slateId ? (slateMap.get(row.slateId) ?? null) : null,
          opponentId: null,
          opponentUsername: null,
          myScore: null,
          opponentScore: null,
          result: "bye",
          isForfeit: false,
        };
      }

      const opponentId = row.userAId === userId ? row.userBId : row.userAId;
      const slateDate = row.slateId ? (slateMap.get(row.slateId) ?? null) : null;
      const session = row.slateId ? sessionBySlate.get(row.slateId) : undefined;
      const h2h = session ? h2hBySession.get(session.id) : undefined;

      if (!h2h) {
        return {
          roundNumber: row.roundNumber,
          slateDate,
          opponentId,
          opponentUsername: opponentId ? (opponentMap.get(opponentId) ?? null) : null,
          myScore: null,
          opponentScore: null,
          result: "loss",
          isForfeit: false,
        };
      }

      const isForfeit = h2h.isForfeit;
      const iWon = h2h.winnerUserId === userId;

      let result: string;
      if (h2h.winnerUserId === null && h2h.loserUserId === null) {
        result = "double_no_show";
      } else if (isForfeit) {
        result = iWon ? "forfeit_win" : "loss";
      } else {
        result = iWon ? "win" : "loss";
      }

      const myScore = iWon ? h2h.winnerScore : h2h.loserScore;
      const oppScore = iWon ? h2h.loserScore : h2h.winnerScore;

      return {
        roundNumber: row.roundNumber,
        slateDate,
        opponentId,
        opponentUsername: opponentId ? (opponentMap.get(opponentId) ?? null) : null,
        myScore: myScore ?? null,
        opponentScore: oppScore ?? null,
        result,
        isForfeit,
      };
    });

    res.json(results);
  } catch (err) {
    req.log.error({ err }, "Failed to get league results");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/leagues/:leagueId", requireAuth, async (req, res): Promise<void> => {
  try {
    const leagueId = parseInt(req.params.leagueId);
    if (isNaN(leagueId)) {
      res.status(400).json({ error: "Invalid league ID" });
      return;
    }

    const requestingUserId = req.user!.userId;

    const leagues = await db
      .select()
      .from(leaguesTable)
      .where(eq(leaguesTable.id, leagueId));

    if (leagues.length === 0) {
      res.status(404).json({ error: "League not found" });
      return;
    }

    const allMembers = await db
      .select({
        userId: leagueMembersTable.userId,
        joinedAt: leagueMembersTable.joinedAt,
        username: usersTable.username,
        status: leagueMembersTable.status,
      })
      .from(leagueMembersTable)
      .innerJoin(usersTable, eq(leagueMembersTable.userId, usersTable.id))
      .where(eq(leagueMembersTable.leagueId, leagueId));

    // Only members (active or pending) may view league details
    const requesterMembership = allMembers.find((m) => m.userId === requestingUserId);
    if (!requesterMembership) {
      res.status(403).json({ error: "Not a member of this league" });
      return;
    }

    const isCreator = requestingUserId === leagues[0].createdBy;
    const activeMembers = allMembers.filter((m) => m.status === "active");
    // Only the creator can see the pending queue
    const pendingMembers = isCreator ? allMembers.filter((m) => m.status === "pending") : [];

    const now = new Date();
    const day = now.getDay();
    const diff = now.getDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(now);
    monday.setDate(diff);
    monday.setHours(0, 0, 0, 0);
    const weekEnd = new Date(monday);
    weekEnd.setDate(weekEnd.getDate() + 7);

    const activeMemberIds = activeMembers.map((m) => m.userId);
    let weeklyScoreMap = new Map<number, string>();

    if (activeMemberIds.length > 0) {
      const scores = await db
        .select({
          userId: lineupsTable.userId,
          totalScore: sql<string>`COALESCE(SUM(CAST(${lineupsTable.totalScore} AS NUMERIC)), 0)::text`,
        })
        .from(lineupsTable)
        .innerJoin(slatesTable, sql`${lineupsTable.slateId} = ${slatesTable.id}`)
        .where(
          sql`${lineupsTable.userId} IN (${sql.join(activeMemberIds.map((id) => sql`${id}`), sql`, `)}) AND ${slatesTable.gameDate} >= ${monday.toISOString().split("T")[0]} AND ${slatesTable.gameDate} < ${weekEnd.toISOString().split("T")[0]}`
        )
        .groupBy(lineupsTable.userId);

      for (const s of scores) {
        weeklyScoreMap.set(s.userId, s.totalScore);
      }
    }

    res.json({
      ...leagues[0],
      members: activeMembers.map((m) => ({
        userId: m.userId,
        username: m.username,
        joinedAt: m.joinedAt,
        weeklyScore: weeklyScoreMap.get(m.userId) ?? null,
        status: "active",
      })),
      pendingMembers: pendingMembers.map((m) => ({
        userId: m.userId,
        username: m.username,
        joinedAt: m.joinedAt,
        status: "pending",
      })),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to get league");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
