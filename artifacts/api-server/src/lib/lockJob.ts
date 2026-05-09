import { createHash } from "crypto";
import { db } from "@workspace/db";
import {
  lineupsTable,
  usersTable,
  leagueMatchupSchedulesTable,
  gameSessionsTable,
  gameSessionEntriesTable,
} from "@workspace/db";
import { eq, and, inArray, isNull, sql } from "drizzle-orm";

function computePairHash(leagueId: number, aId: number, bId: number): string {
  const min = Math.min(aId, bId);
  const max = Math.max(aId, bId);
  return createHash("sha256").update(`${leagueId}:${min}:${max}`).digest("hex");
}

async function getOrCreateSession(
  tx: typeof db,
  params: {
    slateId: number;
    type: "global" | "league";
    leagueId?: number;
    pairHash?: string | null;
  }
): Promise<number> {
  const { slateId, type, leagueId, pairHash } = params;

  const inserted = await tx
    .insert(gameSessionsTable)
    .values({
      slateId,
      type,
      leagueId: leagueId ?? null,
      pairHash: pairHash ?? null,
      status: "pending",
    })
    .onConflictDoNothing()
    .returning({ id: gameSessionsTable.id });

  if (inserted.length > 0) {
    return inserted[0].id;
  }

  const existing = pairHash
    ? await tx
        .select({ id: gameSessionsTable.id })
        .from(gameSessionsTable)
        .where(
          and(
            eq(gameSessionsTable.slateId, slateId),
            eq(gameSessionsTable.type, type),
            eq(gameSessionsTable.pairHash, pairHash)
          )
        )
    : await tx
        .select({ id: gameSessionsTable.id })
        .from(gameSessionsTable)
        .where(
          and(
            eq(gameSessionsTable.slateId, slateId),
            eq(gameSessionsTable.type, type),
            isNull(gameSessionsTable.pairHash)
          )
        );

  return existing[0].id;
}

export interface LockJobResult {
  globalSession: { sessionId: number; entriesCreated: number };
  leagueSessions: Array<{
    leagueId: number;
    sessionId: number;
    pairHash: string;
    entriesCreated: number;
  }>;
  byeEntriesCreated: number;
  schedulesMarkedPlayed: number;
}

export async function runLockJob(slateId: number): Promise<LockJobResult> {
  const result: LockJobResult = {
    globalSession: { sessionId: 0, entriesCreated: 0 },
    leagueSessions: [],
    byeEntriesCreated: 0,
    schedulesMarkedPlayed: 0,
  };

  // ─── Load all lineups submitted for this slate ───────────────────────────────
  const allLineups = await db
    .select({ id: lineupsTable.id, userId: lineupsTable.userId })
    .from(lineupsTable)
    .where(eq(lineupsTable.slateId, slateId));

  const lineupByUser = new Map<number, number>();
  for (const l of allLineups) {
    lineupByUser.set(l.userId, l.id);
  }

  const submittedUserIds = Array.from(lineupByUser.keys());

  // ─── 1. GLOBAL PASS ──────────────────────────────────────────────────────────
  // Always upsert the global session for this slate, even with zero submissions.
  const globalSessionId = await getOrCreateSession(db, { slateId, type: "global" });

  let globalEntriesCreated = 0;
  if (submittedUserIds.length > 0) {
    const optedInUsers = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(and(inArray(usersTable.id, submittedUserIds), eq(usersTable.globalOptIn, true)));

    if (optedInUsers.length > 0) {
      const entryValues = optedInUsers.map((u) => ({
        sessionId: globalSessionId,
        userId: u.id,
        lineupId: lineupByUser.get(u.id) ?? null,
        isBye: false,
        isForfeit: false,
      }));
      const inserted = await db
        .insert(gameSessionEntriesTable)
        .values(entryValues)
        .onConflictDoNothing()
        .returning({ id: gameSessionEntriesTable.id });
      globalEntriesCreated = inserted.length;
    }
  }

  result.globalSession = { sessionId: globalSessionId, entriesCreated: globalEntriesCreated };

  // ─── 2. LEAGUE PASS ──────────────────────────────────────────────────────────
  //
  // IDEMPOTENCY STRATEGY:
  //   Round rows are "claimed" by stamping slate_id on them BEFORE processing.
  //   - First run:  find the current unplayed round per league (slate_id IS NULL),
  //                 stamp slate_id, then process.
  //   - Rerun:      find rows already stamped with this slateId and process them
  //                 again — all inserts are no-ops via unique-constraint conflicts.
  //   This prevents reruns from advancing to the NEXT unplayed round.
  //
  //   The claim+process loop runs inside a transaction to prevent two concurrent
  //   invocations from both claiming the same unplayed round.

  const scheduleRows = await db.transaction(async (tx) => {
    // Check if rows are already claimed for this slate (rerun path).
    const alreadyClaimed = await tx
      .select()
      .from(leagueMatchupSchedulesTable)
      .where(eq(leagueMatchupSchedulesTable.slateId, slateId));

    if (alreadyClaimed.length > 0) {
      // Rerun: return already-claimed rows (they may or may not be played yet).
      return alreadyClaimed;
    }

    // First run: find the current unplayed round (min roundNumber) per league.
    const currentRounds = await tx.execute<{ league_id: number; round_number: number }>(
      sql`
        SELECT league_id, MIN(round_number) AS round_number
        FROM league_matchup_schedules
        WHERE is_played = false AND slate_id IS NULL
        GROUP BY league_id
      `
    );

    if (currentRounds.rows.length === 0) {
      return [];
    }

    // Build a WHERE clause to match each league's current round rows.
    const conditions = currentRounds.rows.map(
      (r) =>
        sql`(${leagueMatchupSchedulesTable.leagueId} = ${r.league_id} AND ${leagueMatchupSchedulesTable.roundNumber} = ${r.round_number} AND ${leagueMatchupSchedulesTable.isPlayed} = false AND ${leagueMatchupSchedulesTable.slateId} IS NULL)`
    );

    // Claim the rows by stamping slateId — concurrent runs will see slate_id
    // already set and take the rerun path above.
    await tx
      .update(leagueMatchupSchedulesTable)
      .set({ slateId })
      .where(sql.join(conditions, sql` OR `));

    // Return the now-claimed rows.
    const claimed = await tx
      .select()
      .from(leagueMatchupSchedulesTable)
      .where(eq(leagueMatchupSchedulesTable.slateId, slateId));

    return claimed;
  });

  if (scheduleRows.length === 0) {
    return result;
  }

  // ── Process each claimed schedule row ──────────────────────────────────────
  const consumedScheduleIds: number[] = [];

  for (const row of scheduleRows) {
    const { leagueId, id: scheduleId, userAId, userBId, byeUserId, isPlayed } = row;

    // Bye row
    if (byeUserId && !userAId && !userBId) {
      const pairHash = computePairHash(leagueId, byeUserId, 0);
      const sessionId = await getOrCreateSession(db, { slateId, type: "league", leagueId, pairHash });

      const byeInserted = await db
        .insert(gameSessionEntriesTable)
        .values({
          sessionId,
          userId: byeUserId,
          lineupId: lineupByUser.get(byeUserId) ?? null,
          isBye: true,
          isForfeit: false,
        })
        .onConflictDoNothing()
        .returning({ id: gameSessionEntriesTable.id });

      const entriesCreated = byeInserted.length;
      result.byeEntriesCreated += entriesCreated;
      result.leagueSessions.push({ leagueId, sessionId, pairHash, entriesCreated });

      if (!isPlayed) consumedScheduleIds.push(scheduleId);
      continue;
    }

    // Malformed row (no pair, no bye)
    if (!userAId || !userBId) {
      if (!isPlayed) consumedScheduleIds.push(scheduleId);
      continue;
    }

    // H2H matchup row
    const pairHash = computePairHash(leagueId, userAId, userBId);
    const sessionId = await getOrCreateSession(db, { slateId, type: "league", leagueId, pairHash });

    const aHasLineup = lineupByUser.has(userAId);
    const bHasLineup = lineupByUser.has(userBId);

    const inserted = await db
      .insert(gameSessionEntriesTable)
      .values([
        {
          sessionId,
          userId: userAId,
          lineupId: aHasLineup ? (lineupByUser.get(userAId) ?? null) : null,
          isBye: false,
          isForfeit: !aHasLineup,
        },
        {
          sessionId,
          userId: userBId,
          lineupId: bHasLineup ? (lineupByUser.get(userBId) ?? null) : null,
          isBye: false,
          isForfeit: !bHasLineup,
        },
      ])
      .onConflictDoNothing()
      .returning({ id: gameSessionEntriesTable.id });

    result.leagueSessions.push({ leagueId, sessionId, pairHash, entriesCreated: inserted.length });

    if (!isPlayed) consumedScheduleIds.push(scheduleId);
  }

  // ─── 3. ADVANCE ROUND POINTER ────────────────────────────────────────────────
  // Only mark rows played that weren't already (idempotent UPDATE).
  if (consumedScheduleIds.length > 0) {
    await db
      .update(leagueMatchupSchedulesTable)
      .set({ isPlayed: true })
      .where(inArray(leagueMatchupSchedulesTable.id, consumedScheduleIds));

    result.schedulesMarkedPlayed = consumedScheduleIds.length;
  }

  return result;
}
