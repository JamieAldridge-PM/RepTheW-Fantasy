import { db } from "@workspace/db";
import {
  usersTable,
  lineupsTable,
  leagueMembersTable,
  leagueMatchupSchedulesTable,
  gameSessionsTable,
  gameSessionEntriesTable,
} from "@workspace/db";
import { eq, and, isNull, inArray } from "drizzle-orm";
import { createHash } from "crypto";
import { logger } from "./logger";

export function makePairHash(aId: number, bId: number): string {
  const [lo, hi] = aId < bId ? [aId, bId] : [bId, aId];
  return createHash("sha256").update(`${lo}:${hi}`).digest("hex");
}

function makeByeHash(userId: number): string {
  return createHash("sha256").update(`bye:${userId}`).digest("hex");
}

async function getOrCreateSession(params: {
  slateId: number;
  type: "global" | "league";
  leagueId?: number | null;
  pairHash?: string | null;
}): Promise<number> {
  const { slateId, type, leagueId, pairHash } = params;

  const existing =
    pairHash != null
      ? await db
          .select({ id: gameSessionsTable.id })
          .from(gameSessionsTable)
          .where(
            and(
              eq(gameSessionsTable.slateId, slateId),
              eq(gameSessionsTable.type, type),
              eq(gameSessionsTable.pairHash, pairHash)
            )
          )
      : await db
          .select({ id: gameSessionsTable.id })
          .from(gameSessionsTable)
          .where(
            and(
              eq(gameSessionsTable.slateId, slateId),
              eq(gameSessionsTable.type, type),
              isNull(gameSessionsTable.pairHash)
            )
          );

  if (existing.length > 0) return existing[0].id;

  const [inserted] = await db
    .insert(gameSessionsTable)
    .values({
      slateId,
      type,
      status: "active",
      leagueId: leagueId ?? null,
      pairHash: pairHash ?? null,
    })
    .returning({ id: gameSessionsTable.id });

  return inserted.id;
}

export async function runLockJob(slateId: number): Promise<{
  globalEntries: number;
  leagueSessionsCreated: number;
  byeEntriesCreated: number;
}> {
  logger.info({ slateId }, "LockJob: starting");

  // 1. Load all lineups for this slate
  const lineups = await db
    .select({ id: lineupsTable.id, userId: lineupsTable.userId })
    .from(lineupsTable)
    .where(eq(lineupsTable.slateId, slateId));

  const lineupByUser = new Map(lineups.map((l) => [l.userId, l.id]));

  // 2. Global pass — users with globalOptIn=true who submitted a lineup
  const optInUsers = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.globalOptIn, true));

  const globalEntrants = optInUsers.filter((u) => lineupByUser.has(u.id));

  const globalSessionId = await getOrCreateSession({ slateId, type: "global" });

  const existingGlobalEntries = await db
    .select({ id: gameSessionEntriesTable.id })
    .from(gameSessionEntriesTable)
    .where(eq(gameSessionEntriesTable.sessionId, globalSessionId));

  let globalEntries = 0;
  if (existingGlobalEntries.length === 0 && globalEntrants.length > 0) {
    await db.insert(gameSessionEntriesTable).values(
      globalEntrants.map((u) => ({
        sessionId: globalSessionId,
        userId: u.id,
        lineupId: lineupByUser.get(u.id) ?? null,
      }))
    );
    globalEntries = globalEntrants.length;
  } else {
    globalEntries = existingGlobalEntries.length;
  }

  // 3. League pass
  const allMemberships = await db
    .select({ leagueId: leagueMembersTable.leagueId, userId: leagueMembersTable.userId })
    .from(leagueMembersTable);

  const leagueSet = new Set(allMemberships.map((m) => m.leagueId));

  let leagueSessionsCreated = 0;
  let byeEntriesCreated = 0;
  const scheduleRowsToMark: number[] = [];

  for (const leagueId of leagueSet) {
    const unplayedRows = await db
      .select({
        id: leagueMatchupSchedulesTable.id,
        roundNumber: leagueMatchupSchedulesTable.roundNumber,
        userAId: leagueMatchupSchedulesTable.userAId,
        userBId: leagueMatchupSchedulesTable.userBId,
        byeUserId: leagueMatchupSchedulesTable.byeUserId,
      })
      .from(leagueMatchupSchedulesTable)
      .where(
        and(
          eq(leagueMatchupSchedulesTable.leagueId, leagueId),
          eq(leagueMatchupSchedulesTable.isPlayed, false)
        )
      );

    if (unplayedRows.length === 0) continue;

    const minRound = Math.min(...unplayedRows.map((r) => r.roundNumber));
    const currentRoundRows = unplayedRows.filter((r) => r.roundNumber === minRound);

    for (const row of currentRoundRows) {
      if (row.byeUserId != null) {
        // Bye row
        const byeHash = makeByeHash(row.byeUserId);
        const sessionId = await getOrCreateSession({ slateId, type: "league", leagueId, pairHash: byeHash });

        const existingEntries = await db
          .select({ id: gameSessionEntriesTable.id })
          .from(gameSessionEntriesTable)
          .where(eq(gameSessionEntriesTable.sessionId, sessionId));

        if (existingEntries.length === 0) {
          await db.insert(gameSessionEntriesTable).values({
            sessionId,
            userId: row.byeUserId,
            lineupId: lineupByUser.get(row.byeUserId) ?? null,
            isBye: true,
          });
          byeEntriesCreated++;
          leagueSessionsCreated++;
        }

        scheduleRowsToMark.push(row.id);
      } else if (row.userAId != null && row.userBId != null) {
        // H2H pair
        const pairHash = makePairHash(row.userAId, row.userBId);
        const sessionId = await getOrCreateSession({ slateId, type: "league", leagueId, pairHash });

        const existingEntries = await db
          .select({ id: gameSessionEntriesTable.id })
          .from(gameSessionEntriesTable)
          .where(eq(gameSessionEntriesTable.sessionId, sessionId));

        if (existingEntries.length === 0) {
          const aLineupId = lineupByUser.get(row.userAId) ?? null;
          const bLineupId = lineupByUser.get(row.userBId) ?? null;

          await db.insert(gameSessionEntriesTable).values([
            {
              sessionId,
              userId: row.userAId,
              lineupId: aLineupId,
              isForfeit: aLineupId === null,
            },
            {
              sessionId,
              userId: row.userBId,
              lineupId: bLineupId,
              isForfeit: bLineupId === null,
            },
          ]);
          leagueSessionsCreated++;
        }

        scheduleRowsToMark.push(row.id);
      }
    }
  }

  // 4. Mark consumed schedule rows as played
  if (scheduleRowsToMark.length > 0) {
    await db
      .update(leagueMatchupSchedulesTable)
      .set({ isPlayed: true })
      .where(inArray(leagueMatchupSchedulesTable.id, scheduleRowsToMark));
  }

  logger.info({ slateId, globalEntries, leagueSessionsCreated, byeEntriesCreated }, "LockJob: complete");
  return { globalEntries, leagueSessionsCreated, byeEntriesCreated };
}
