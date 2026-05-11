/**
 * H2H League Seed Script
 *
 * Populates a "H2H Test League" with three test users and a full season of
 * matchup history covering every result state the UI can render:
 *   Win, Loss, Bye, Forfeit Win, Double No-Show, and an active live matchup.
 *
 * Three users are used intentionally (not two): a standard round-robin with an
 * odd number of participants gives one player a bye each round. Two users would
 * never produce a bye, so the Bye matchup state could not be exercised.
 *
 * Rerun-safe: cleanup removes ONLY records this seed owns (the league, its
 * members/schedule/sessions/results/standings, and the dedicated test users
 * with their lineups). Slates and games are never deleted — any date collision
 * reuses the existing slate rather than failing, and games accumulate as
 * harmless orphans that don't affect app behaviour.
 *
 * Usage:
 *   pnpm db:seed
 */

import { db } from "@workspace/db";
import {
  usersTable,
  gamesTable,
  slatesTable,
  leaguesTable,
  leagueMembersTable,
  leaderboardEntriesTable,
  leagueMatchupSchedulesTable,
  leagueStandingsTable,
  gameSessionsTable,
  h2hResultsTable,
  lineupsTable,
  lineupPicksTable,
} from "@workspace/db";
import { eq, like, inArray, and, or } from "drizzle-orm";

// ─── Constants ───────────────────────────────────────────────────────────────
// Phone prefix distinct from demo-seed (+15550000xxx) to avoid conflicts.
const H2H_PHONE_PREFIX = "+15550100";
const INVITE_CODE = "H2H-TEST";
const LEAGUE_NAME = "H2H Test League";

const TEST_USERS = [
  { username: "H2H_UserAlpha", phone: `${H2H_PHONE_PREFIX}001`, favoriteTeam: "NY" },
  { username: "H2H_UserBeta",  phone: `${H2H_PHONE_PREFIX}002`, favoriteTeam: "LV" },
  { username: "H2H_UserGamma", phone: `${H2H_PHONE_PREFIX}003`, favoriteTeam: "IND" },
];

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Returns a YYYY-MM-DD date string offset by `daysAgo` days from today. */
function pastDate(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().split("T")[0];
}

/** Returns today's YYYY-MM-DD date string. */
function todayDate(): string {
  return new Date().toISOString().split("T")[0];
}

/** Builds a past tip-off timestamp (daysAgo days ago at 7pm local). */
function pastTipOff(daysAgo: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(19, 0, 0, 0);
  return d;
}

/** Builds a live tip-off timestamp (today at 7pm — already started). */
function liveTipOff(): Date {
  const d = new Date();
  d.setHours(19, 0, 0, 0);
  return d;
}

/**
 * Returns a valid slateId for the given date.
 * If a slate already exists for that date, it is reused without modification.
 * Otherwise a new slate is created that includes the provided gameId.
 * Slates are never deleted in cleanup, so this operation is always safe.
 */
async function getOrCreateSlate(gameDate: string, gameId: number): Promise<number> {
  const inserted = await db
    .insert(slatesTable)
    .values({ gameDate, gameIds: [gameId] })
    .onConflictDoNothing()
    .returning();

  if (inserted.length > 0) {
    return inserted[0].id;
  }

  // A slate already exists for this date — reuse it.
  const [existing] = await db
    .select({ id: slatesTable.id })
    .from(slatesTable)
    .where(eq(slatesTable.gameDate, gameDate));

  console.log(`   ⚠️  Slate for ${gameDate} already exists (id: ${existing.id}), reusing`);
  return existing.id;
}

// ─── Cleanup ─────────────────────────────────────────────────────────────────

/**
 * Removes all records that belong exclusively to the H2H Test League and its
 * dedicated test users. Slates and games are intentionally left untouched to
 * avoid accidentally deleting shared or unrelated data.
 */
async function cleanupExistingData(): Promise<void> {
  console.log("🧹 Checking for existing H2H Test League data to clean up...");

  // Find the test league by name OR by the known invite code — handles the
  // edge case where a prior run left a stale entry under a different name.
  const existingLeagues = await db
    .select()
    .from(leaguesTable)
    .where(or(eq(leaguesTable.name, LEAGUE_NAME), eq(leaguesTable.inviteCode, INVITE_CODE)));

  for (const league of existingLeagues) {
    const leagueId = league.id;

    // ── H2H results (via game sessions) ─────────────────────────────────────
    const sessions = await db
      .select({ id: gameSessionsTable.id })
      .from(gameSessionsTable)
      .where(eq(gameSessionsTable.leagueId, leagueId));

    const sessionIds = sessions.map((s) => s.id);
    if (sessionIds.length > 0) {
      await db.delete(h2hResultsTable).where(inArray(h2hResultsTable.sessionId, sessionIds));
    }

    // ── Game sessions → schedule rows → league metadata ──────────────────────
    await db.delete(gameSessionsTable).where(eq(gameSessionsTable.leagueId, leagueId));
    await db.delete(leagueMatchupSchedulesTable).where(eq(leagueMatchupSchedulesTable.leagueId, leagueId));
    await db.delete(leagueStandingsTable).where(eq(leagueStandingsTable.leagueId, leagueId));
    await db.delete(leaderboardEntriesTable).where(eq(leaderboardEntriesTable.leagueId, leagueId));
    await db.delete(leagueMembersTable).where(eq(leagueMembersTable.leagueId, leagueId));
    await db.delete(leaguesTable).where(eq(leaguesTable.id, leagueId));
  }

  // ── Lineups (+ picks) that belong to test users ──────────────────────────
  // We scope by user phone prefix so we never touch other users' lineups.
  const testUsers = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(like(usersTable.phone, `${H2H_PHONE_PREFIX}%`));
  const testUserIds = testUsers.map((u) => u.id);

  if (testUserIds.length > 0) {
    const seededLineups = await db
      .select({ id: lineupsTable.id })
      .from(lineupsTable)
      .where(inArray(lineupsTable.userId, testUserIds));

    const lineupIds = seededLineups.map((l) => l.id);
    if (lineupIds.length > 0) {
      // Delete picks before lineups (FK dependency)
      await db.delete(lineupPicksTable).where(inArray(lineupPicksTable.lineupId, lineupIds));
      await db.delete(lineupsTable).where(inArray(lineupsTable.id, lineupIds));
    }

    await db.delete(usersTable).where(inArray(usersTable.id, testUserIds));
  }

  // NOTE: Slates and games are intentionally NOT deleted here. Deleting
  // slates could inadvertently remove data shared with other leagues, other
  // game sessions, or lineups from real users. On a dev database the
  // accumulated orphan records from repeated seeding are negligible.

  console.log("   ✅ Cleanup complete");
}

// ─── Main seed function ──────────────────────────────────────────────────────

async function h2hSeed(): Promise<void> {
  console.log("🏀 Running H2H Test League seed...\n");

  // ── 1. Cleanup any previous run ──────────────────────────────────────────
  await cleanupExistingData();

  // ── 2. Create test users ─────────────────────────────────────────────────
  console.log("👤 Creating H2H test users...");
  const users = await db
    .insert(usersTable)
    .values(
      TEST_USERS.map((u) => ({
        username: u.username,
        phone: u.phone,
        authProvider: "phone" as const,
        favoriteTeam: u.favoriteTeam,
        favoriteTeams: [],
      }))
    )
    .returning();

  const [userA, userB, userC] = users;
  console.log(`   ✅ Created: ${users.map((u) => u.username).join(", ")}`);

  // ── 3. Create the league ─────────────────────────────────────────────────
  console.log("🏅 Creating H2H Test League...");
  const [league] = await db
    .insert(leaguesTable)
    .values({ name: LEAGUE_NAME, createdBy: userA.id, inviteCode: INVITE_CODE })
    .returning();

  await db.insert(leagueMembersTable).values([
    { leagueId: league.id, userId: userA.id },
    { leagueId: league.id, userId: userB.id },
    { leagueId: league.id, userId: userC.id },
  ]);
  console.log(`   ✅ League "${league.name}" (code: ${league.inviteCode}) with 3 members`);

  // ── 4. Create games + slates for 5 past rounds + 1 active round ─────────
  //
  // Round schedule (3-user round-robin, 1 match + 1 bye per round):
  //
  //   Round 1 (42 days ago): A vs B → A wins          | C gets bye
  //   Round 2 (35 days ago): A vs C → A forfeit win   | B gets bye
  //   Round 3 (28 days ago): B vs C → double no-show  | A gets bye
  //   Round 4 (21 days ago): A vs B → B wins (A loses)| C gets bye
  //   Round 5 (14 days ago): A vs C → A wins          | B gets bye
  //   Round 6 (today, live): B vs C → active          | A gets bye
  //
  // For each round: always create a fresh game (small, harmless record) and
  // use getOrCreateSlate to either create a new slate or reuse an existing
  // one for that date without modifying it.
  //
  console.log("🗓️  Creating slates and games for 6 rounds...");

  const roundDaysAgo = [42, 35, 28, 21, 14, 0];
  const slatesByRound: { slateId: number; gameId: number }[] = [];

  for (let i = 0; i < 6; i++) {
    const daysAgo = roundDaysAgo[i];
    const isToday = daysAgo === 0;
    const date = isToday ? todayDate() : pastDate(daysAgo);
    const tipOff = isToday ? liveTipOff() : pastTipOff(daysAgo);
    const status = isToday ? "live" : "final";

    const [game] = await db
      .insert(gamesTable)
      .values({ homeTeam: "NY", awayTeam: "LV", tipOffAt: tipOff, status })
      .returning();

    const slateId = await getOrCreateSlate(date, game.id);
    slatesByRound.push({ slateId, gameId: game.id });
  }

  console.log(`   ✅ 6 slates ready (rounds 1–5 final, round 6 live)`);

  // ── 5. Build matchup schedule ────────────────────────────────────────────
  console.log("📋 Building matchup schedule...");

  // Each round: one match row + one bye row.
  // Round 6 (index 5): isPlayed=false, slateId set → active/live matchup.
  const scheduleRows = [
    // Round 1: A vs B (played), C bye (played)
    { roundNumber: 1, userAId: userA.id, userBId: userB.id, byeUserId: null, slateId: slatesByRound[0].slateId, isPlayed: true },
    { roundNumber: 1, userAId: null, userBId: null, byeUserId: userC.id, slateId: slatesByRound[0].slateId, isPlayed: true },
    // Round 2: A vs C (played), B bye (played)
    { roundNumber: 2, userAId: userA.id, userBId: userC.id, byeUserId: null, slateId: slatesByRound[1].slateId, isPlayed: true },
    { roundNumber: 2, userAId: null, userBId: null, byeUserId: userB.id, slateId: slatesByRound[1].slateId, isPlayed: true },
    // Round 3: B vs C (played), A bye (played)
    { roundNumber: 3, userAId: userB.id, userBId: userC.id, byeUserId: null, slateId: slatesByRound[2].slateId, isPlayed: true },
    { roundNumber: 3, userAId: null, userBId: null, byeUserId: userA.id, slateId: slatesByRound[2].slateId, isPlayed: true },
    // Round 4: A vs B (played), C bye (played)
    { roundNumber: 4, userAId: userA.id, userBId: userB.id, byeUserId: null, slateId: slatesByRound[3].slateId, isPlayed: true },
    { roundNumber: 4, userAId: null, userBId: null, byeUserId: userC.id, slateId: slatesByRound[3].slateId, isPlayed: true },
    // Round 5: A vs C (played), B bye (played)
    { roundNumber: 5, userAId: userA.id, userBId: userC.id, byeUserId: null, slateId: slatesByRound[4].slateId, isPlayed: true },
    { roundNumber: 5, userAId: null, userBId: null, byeUserId: userB.id, slateId: slatesByRound[4].slateId, isPlayed: true },
    // Round 6: B vs C (active/live), A bye (active)
    { roundNumber: 6, userAId: userB.id, userBId: userC.id, byeUserId: null, slateId: slatesByRound[5].slateId, isPlayed: false },
    { roundNumber: 6, userAId: null, userBId: null, byeUserId: userA.id, slateId: slatesByRound[5].slateId, isPlayed: false },
  ];

  await db.insert(leagueMatchupSchedulesTable).values(
    scheduleRows.map((r) => ({ leagueId: league.id, ...r }))
  );
  console.log(`   ✅ ${scheduleRows.length} schedule rows inserted`);

  // ── 6. Create game sessions for played rounds (rounds 1–5) ───────────────
  console.log("🎮 Creating game sessions for completed rounds...");

  const sessions: { roundIndex: number; sessionId: number }[] = [];

  for (let i = 0; i < 5; i++) {
    const { slateId } = slatesByRound[i];
    const [session] = await db
      .insert(gameSessionsTable)
      .values({ slateId, type: "league", leagueId: league.id, status: "final" })
      .returning();
    sessions.push({ roundIndex: i, sessionId: session.id });
  }

  console.log(`   ✅ 5 game sessions (final status)`);

  // ── 7. Insert H2H results for each played round ──────────────────────────
  //
  // States demonstrated:
  //   Round 1 → A wins over B   (normal win/loss)
  //   Round 2 → A forfeit win   (C forfeited, isForfeit=true, loserScore null)
  //   Round 3 → Double no-show  (winnerUserId=null, loserUserId=null)
  //   Round 4 → B wins over A   (normal win/loss, A loses)
  //   Round 5 → A wins over C   (normal win/loss)
  //
  // Note: the /results and /matchup/current queries now fetch all h2h rows
  // for a session without a userId filter so that null/null rows (double
  // no-show) are returned correctly.
  //
  console.log("📊 Inserting H2H results...");

  await db.insert(h2hResultsTable).values([
    // Round 1: A wins over B — normal win (W for A, L for B)
    {
      sessionId: sessions[0].sessionId,
      winnerUserId: userA.id,
      loserUserId: userB.id,
      winnerScore: "87.50",
      loserScore: "72.30",
      isForfeit: false,
    },
    // Round 2: A forfeit win over C — C did not submit a lineup
    {
      sessionId: sessions[1].sessionId,
      winnerUserId: userA.id,
      loserUserId: userC.id,
      winnerScore: "74.20",
      loserScore: null,
      isForfeit: true,
    },
    // Round 3: Double no-show — neither B nor C submitted a lineup
    {
      sessionId: sessions[2].sessionId,
      winnerUserId: null,
      loserUserId: null,
      winnerScore: null,
      loserScore: null,
      isForfeit: false,
    },
    // Round 4: B wins over A — normal win (W for B, L for A)
    {
      sessionId: sessions[3].sessionId,
      winnerUserId: userB.id,
      loserUserId: userA.id,
      winnerScore: "91.80",
      loserScore: "68.40",
      isForfeit: false,
    },
    // Round 5: A wins over C — normal win (W for A, L for C)
    {
      sessionId: sessions[4].sessionId,
      winnerUserId: userA.id,
      loserUserId: userC.id,
      winnerScore: "95.10",
      loserScore: "61.70",
      isForfeit: false,
    },
  ]);
  console.log(`   ✅ 5 H2H results inserted`);

  // ── 8. Seed round-6 lineups so /matchup/current returns state:"live" ──────
  //
  // The /matchup/current endpoint checks whether the authenticated user has a
  // lineup row for the current slate. Without it the response is
  // state:"not_entered". Picks are intentionally omitted — only the lineup
  // row is needed for the matchup card; picks are only used by /day-picks.
  //
  console.log("📝 Seeding round-6 lineups for live matchup...");
  const liveSlateId = slatesByRound[5].slateId;
  await db.insert(lineupsTable).values([
    { userId: userB.id, slateId: liveSlateId, totalScore: "78.50" },
    { userId: userC.id, slateId: liveSlateId, totalScore: "55.20" },
  ]);
  console.log(`   ✅ Lineups seeded for ${userB.username} (78.5 pts) and ${userC.username} (55.2 pts)`);

  // ── 9. Compute and insert standings ──────────────────────────────────────
  //
  // UserA: W(R1) + ForfeitW(R2) + Bye(R3) + L(R4) + W(R5)
  //   wins=3, losses=1, byes=1, forfeitsReceived=1
  //   totalScore = 87.50 + 74.20 + 68.40 + 95.10 = 325.20
  //   currentStreak = +1 (last played round R5 = win)
  //
  // UserB: L(R1) + Bye(R2) + DNShow(R3) + W(R4) + Bye(R5)
  //   wins=1, losses=1, byes=2, forfeitsReceived=0
  //   totalScore = 72.30 + 91.80 = 164.10
  //   currentStreak = +1 (last scored round R4 = win)
  //
  // UserC: Bye(R1) + ForfeitL(R2) + DNShow(R3) + Bye(R4) + L(R5)
  //   wins=0, losses=2, byes=2, forfeitsReceived=0
  //   totalScore = 61.70
  //   currentStreak = -2 (lost R2 and R5)
  //
  console.log("🏆 Computing and inserting standings...");

  await db.insert(leagueStandingsTable).values([
    {
      leagueId: league.id,
      userId: userA.id,
      wins: 3,
      losses: 1,
      byes: 1,
      forfeitsReceived: 1,
      totalScore: "325.20",
      currentStreak: 1,
    },
    {
      leagueId: league.id,
      userId: userB.id,
      wins: 1,
      losses: 1,
      byes: 2,
      forfeitsReceived: 0,
      totalScore: "164.10",
      currentStreak: 1,
    },
    {
      leagueId: league.id,
      userId: userC.id,
      wins: 0,
      losses: 2,
      byes: 2,
      forfeitsReceived: 0,
      totalScore: "61.70",
      currentStreak: -2,
    },
  ]);
  console.log(`   ✅ Standings inserted`);

  // ── 10. Summary ───────────────────────────────────────────────────────────
  console.log("\n🎉 H2H seed complete!\n");
  console.log("League:", LEAGUE_NAME, `(invite code: ${league.inviteCode})`);
  console.log("\nTest users (sign in with OTP code 000000):");
  console.log(`   ${userA.username.padEnd(20)} phone: ${userA.phone}  → 3W 1L (current: bye week)`);
  console.log(`   ${userB.username.padEnd(20)} phone: ${userB.phone}  → 1W 1L (current: live vs ${userC.username})`);
  console.log(`   ${userC.username.padEnd(20)} phone: ${userC.phone}  → 0W 2L (current: live vs ${userB.username})`);
  console.log("\nResult states covered:");
  console.log("   ✓ Win            (Round 1 — UserAlpha)");
  console.log("   ✓ Loss           (Round 1 — UserBeta)");
  console.log("   ✓ Bye            (Round 1 — UserGamma)");
  console.log("   ✓ Forfeit Win    (Round 2 — UserAlpha)");
  console.log("   ✓ Double No-Show (Round 3 — UserBeta & UserGamma)");
  console.log("   ✓ Active/Live    (Round 6 — UserBeta vs UserGamma)");
  console.log("   ✓ Bye (current)  (Round 6 — UserAlpha)\n");
}

h2hSeed().catch((err) => {
  console.error("H2H seed failed:", err);
  process.exit(1);
});
