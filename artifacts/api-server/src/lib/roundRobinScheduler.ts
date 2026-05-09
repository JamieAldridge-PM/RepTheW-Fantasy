import { db as defaultDb } from "@workspace/db";
import { leagueMatchupSchedulesTable } from "@workspace/db";
import { and, eq, or } from "drizzle-orm";

export interface MatchupPair {
  userAId: number | null;
  userBId: number | null;
  byeUserId: number | null;
}

export interface Round {
  roundNumber: number;
  matchups: MatchupPair[];
}

/**
 * Generates a full round-robin schedule using the standard circle method.
 * - For even N: produces N-1 rounds, each with N/2 matchups.
 * - For odd N: inserts a virtual bye slot, produces N rounds,
 *   each with (N-1)/2 matchups and one bye row per round.
 *
 * The input is shuffled before building rounds so repeated regenerations
 * look different (randomised fixed seat).
 */
export function generateRoundRobin(memberIds: number[]): Round[] {
  if (memberIds.length < 2) return [];

  const isOdd = memberIds.length % 2 === 1;

  // Shuffle to randomise which member occupies the fixed seat
  const shuffled = [...memberIds].sort(() => Math.random() - 0.5);

  // For odd counts, insert a virtual null (bye) as the fixed element
  const participants: (number | null)[] = isOdd
    ? [null, ...shuffled]
    : shuffled;

  const n = participants.length;
  const numRounds = n - 1;
  const rounds: Round[] = [];

  // ring[0] stays fixed; ring[1..n-1] rotate each round
  const ring: (number | null)[] = [...participants];

  for (let r = 0; r < numRounds; r++) {
    const matchups: MatchupPair[] = [];

    for (let i = 0; i < n / 2; i++) {
      const a = ring[i];
      const b = ring[n - 1 - i];

      if (a === null) {
        matchups.push({ userAId: null, userBId: null, byeUserId: b });
      } else if (b === null) {
        matchups.push({ userAId: null, userBId: null, byeUserId: a });
      } else {
        matchups.push({ userAId: a, userBId: b, byeUserId: null });
      }
    }

    rounds.push({ roundNumber: r + 1, matchups });

    // Rotate: fix ring[0], rotate ring[1..n-1] rightward by one
    const last = ring[n - 1];
    for (let i = n - 1; i > 1; i--) {
      ring[i] = ring[i - 1];
    }
    ring[1] = last;
  }

  return rounds;
}

/**
 * Deletes all unplayed schedule rows for the league, then inserts a fresh
 * round-robin schedule for the provided member list.
 *
 * Completed rounds recorded in h2h_results are in a separate table and are
 * never touched here.
 */
export async function generateAndStoreSchedule(
  leagueId: number,
  memberIds: number[],
  db = defaultDb
): Promise<void> {
  await db
    .delete(leagueMatchupSchedulesTable)
    .where(
      and(
        eq(leagueMatchupSchedulesTable.leagueId, leagueId),
        eq(leagueMatchupSchedulesTable.isPlayed, false)
      )
    );

  if (memberIds.length < 2) return;

  const rounds = generateRoundRobin(memberIds);

  const rows = rounds.flatMap((round) =>
    round.matchups.map((m) => ({
      leagueId,
      roundNumber: round.roundNumber,
      userAId: m.userAId,
      userBId: m.userBId,
      byeUserId: m.byeUserId,
      isPlayed: false,
    }))
  );

  if (rows.length > 0) {
    await db.insert(leagueMatchupSchedulesTable).values(rows);
  }
}

/**
 * Handles schedule cleanup when a member leaves a league.
 *
 * Default (new count is even, or < 2): deletes only unplayed rows that
 * reference the departing user. Other matchups in those rounds are preserved.
 *
 * New count is odd: the remaining schedule needs bye rows added. Delete all
 * unplayed rows and regenerate from scratch so bye rotation is fair going
 * forward.
 *
 * Special case < 2: full regeneration (no-op since generateAndStoreSchedule
 * returns early for fewer than 2 members).
 */
export async function handleMemberLeave(
  leagueId: number,
  leavingUserId: number,
  remainingMemberIds: number[],
  db = defaultDb
): Promise<void> {
  const newCount = remainingMemberIds.length;

  if (newCount < 2 || newCount % 2 === 1) {
    // Odd remaining count: byes need to be (re)introduced — regenerate fully
    // so the bye rotation is calculated fairly across all unplayed rounds.
    // Also handles degenerate < 2 case.
    await generateAndStoreSchedule(leagueId, remainingMemberIds, db);
    return;
  }

  // Even remaining count: the matchups that don't involve the departing member
  // are still valid. Only remove unplayed rows that reference them.
  await db
    .delete(leagueMatchupSchedulesTable)
    .where(
      and(
        eq(leagueMatchupSchedulesTable.leagueId, leagueId),
        eq(leagueMatchupSchedulesTable.isPlayed, false),
        or(
          eq(leagueMatchupSchedulesTable.userAId, leavingUserId),
          eq(leagueMatchupSchedulesTable.userBId, leavingUserId),
          eq(leagueMatchupSchedulesTable.byeUserId, leavingUserId)
        )
      )
    );
}
