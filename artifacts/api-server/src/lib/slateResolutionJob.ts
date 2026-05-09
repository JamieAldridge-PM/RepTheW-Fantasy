import { db } from "@workspace/db";
import {
  slatesTable,
  lineupsTable,
  gameSessionsTable,
  gameSessionEntriesTable,
  h2hResultsTable,
  leagueStandingsTable,
  leaderboardEntriesTable,
  leagueMembersTable,
} from "@workspace/db";
import { eq, and, isNull, inArray, asc } from "drizzle-orm";
import { logger } from "./logger";

function getWeekOf(dateStr: string): string {
  const date = new Date(dateStr + "T12:00:00Z");
  const day = date.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(date);
  monday.setUTCDate(date.getUTCDate() + diff);
  return monday.toISOString().split("T")[0];
}

export function computeDenseRanks(scores: number[]): number[] {
  const sorted = [...scores].sort((a, b) => b - a);
  const rankMap = new Map<number, number>();
  let rank = 0;
  let prev: number | null = null;
  for (const score of sorted) {
    if (prev === null || score < prev) {
      rank++;
      prev = score;
    }
    if (!rankMap.has(score)) rankMap.set(score, rank);
  }
  return scores.map((s) => rankMap.get(s) ?? rank);
}

function computeStreak(results: Array<"win" | "loss">): number {
  if (results.length === 0) return 0;
  const last = results[results.length - 1];
  let streak = 0;
  for (let i = results.length - 1; i >= 0; i--) {
    if (results[i] === last) streak++;
    else break;
  }
  return last === "win" ? streak : -streak;
}

export async function runResolutionJob(slateId: number): Promise<{
  entriesScored: number;
  h2hResultsWritten: number;
  leaguesRebuilt: number;
}> {
  logger.info({ slateId }, "ResolutionJob: starting");

  const slateRows = await db
    .select({ gameDate: slatesTable.gameDate })
    .from(slatesTable)
    .where(eq(slatesTable.id, slateId));

  if (slateRows.length === 0) throw new Error(`Slate ${slateId} not found`);
  const weekOf = getWeekOf(slateRows[0].gameDate);

  // Load all sessions for this slate
  const sessions = await db
    .select()
    .from(gameSessionsTable)
    .where(eq(gameSessionsTable.slateId, slateId));

  if (sessions.length === 0) {
    logger.warn({ slateId }, "ResolutionJob: no sessions found — run lock job first");
    return { entriesScored: 0, h2hResultsWritten: 0, leaguesRebuilt: 0 };
  }

  const sessionIds = sessions.map((s) => s.id);

  // Load all entries
  const allEntries = await db
    .select()
    .from(gameSessionEntriesTable)
    .where(inArray(gameSessionEntriesTable.sessionId, sessionIds));

  // 1. Score computation — pull finalScore from lineupsTable.totalScore
  const lineupIds = allEntries
    .map((e) => e.lineupId)
    .filter((id): id is number => id != null);

  const lineupScoreMap = new Map<number, string>();
  if (lineupIds.length > 0) {
    const lineupRows = await db
      .select({ id: lineupsTable.id, totalScore: lineupsTable.totalScore })
      .from(lineupsTable)
      .where(inArray(lineupsTable.id, lineupIds));
    for (const l of lineupRows) {
      if (l.totalScore != null) lineupScoreMap.set(l.id, l.totalScore);
    }
  }

  let entriesScored = 0;
  for (const entry of allEntries) {
    if (entry.isBye) continue;
    const score = entry.lineupId != null ? (lineupScoreMap.get(entry.lineupId) ?? null) : null;
    await db
      .update(gameSessionEntriesTable)
      .set({ finalScore: score })
      .where(eq(gameSessionEntriesTable.id, entry.id));
    if (score != null) entriesScored++;
  }

  // Reload entries with updated scores
  const scoredEntries = await db
    .select()
    .from(gameSessionEntriesTable)
    .where(inArray(gameSessionEntriesTable.sessionId, sessionIds));

  const entriesBySession = new Map<number, typeof scoredEntries>();
  for (const e of scoredEntries) {
    const arr = entriesBySession.get(e.sessionId) ?? [];
    arr.push(e);
    entriesBySession.set(e.sessionId, arr);
  }

  // 2. Global ranking
  const globalSession = sessions.find((s) => s.type === "global" && s.pairHash == null);
  if (globalSession) {
    const globalEntries = (entriesBySession.get(globalSession.id) ?? [])
      .filter((e) => !e.isBye && e.finalScore != null)
      .sort((a, b) => parseFloat(b.finalScore!) - parseFloat(a.finalScore!));

    const scores = globalEntries.map((e) => parseFloat(e.finalScore!));
    const ranks = computeDenseRanks(scores);
    const rankedEntries = globalEntries.map((e, i) => ({ ...e, rank: ranks[i] }));

    for (const entry of rankedEntries) {
      await db
        .update(gameSessionEntriesTable)
        .set({ rank: entry.rank })
        .where(eq(gameSessionEntriesTable.id, entry.id));

      await db
        .delete(leaderboardEntriesTable)
        .where(
          and(
            eq(leaderboardEntriesTable.userId, entry.userId),
            eq(leaderboardEntriesTable.scope, "global"),
            eq(leaderboardEntriesTable.weekOf, weekOf)
          )
        );

      await db.insert(leaderboardEntriesTable).values({
        userId: entry.userId,
        leagueId: null,
        scope: "global",
        totalScore: entry.finalScore!,
        rank: entry.rank,
        weekOf,
      });
    }
  }

  // 3. H2H winner determination
  const leagueSessions = sessions.filter((s) => s.type === "league" && s.leagueId != null);
  let h2hResultsWritten = 0;
  const affectedLeagueIds = new Set<number>();

  for (const session of leagueSessions) {
    if (session.leagueId == null) continue;
    affectedLeagueIds.add(session.leagueId);

    const sessionEntries = entriesBySession.get(session.id) ?? [];

    // Idempotent: delete and rewrite
    await db.delete(h2hResultsTable).where(eq(h2hResultsTable.sessionId, session.id));

    // Bye sessions — no h2h result row; standings handles byes separately
    const byeEntry = sessionEntries.find((e) => e.isBye);
    if (byeEntry) continue;

    const playingEntries = sessionEntries.filter((e) => !e.isBye);
    if (playingEntries.length < 2) continue;

    const [entryA, entryB] = playingEntries;
    const scoreA = entryA.finalScore != null ? parseFloat(entryA.finalScore) : null;
    const scoreB = entryB.finalScore != null ? parseFloat(entryB.finalScore) : null;

    // Double no-show
    if (scoreA === null && scoreB === null) {
      await db.insert(h2hResultsTable).values({
        sessionId: session.id,
        winnerUserId: null,
        loserUserId: null,
        winnerScore: null,
        loserScore: null,
        isForfeit: false,
      });
      h2hResultsWritten++;
      continue;
    }

    let winnerId: number | null;
    let loserId: number | null;
    let winnerScore: string | null;
    let loserScore: string | null;
    let isForfeit = false;

    if (scoreA === null) {
      winnerId = entryB.userId;
      loserId = entryA.userId;
      winnerScore = entryB.finalScore;
      loserScore = null;
      isForfeit = true;
    } else if (scoreB === null) {
      winnerId = entryA.userId;
      loserId = entryB.userId;
      winnerScore = entryA.finalScore;
      loserScore = null;
      isForfeit = true;
    } else if (scoreA > scoreB) {
      winnerId = entryA.userId;
      loserId = entryB.userId;
      winnerScore = entryA.finalScore;
      loserScore = entryB.finalScore;
    } else if (scoreB > scoreA) {
      winnerId = entryB.userId;
      loserId = entryA.userId;
      winnerScore = entryB.finalScore;
      loserScore = entryA.finalScore;
    } else {
      // Tie — break by submission time (earlier wins)
      let timeA = Infinity;
      let timeB = Infinity;

      if (entryA.lineupId) {
        const [la] = await db
          .select({ submittedAt: lineupsTable.submittedAt })
          .from(lineupsTable)
          .where(eq(lineupsTable.id, entryA.lineupId));
        if (la?.submittedAt) timeA = new Date(la.submittedAt).getTime();
      }
      if (entryB.lineupId) {
        const [lb] = await db
          .select({ submittedAt: lineupsTable.submittedAt })
          .from(lineupsTable)
          .where(eq(lineupsTable.id, entryB.lineupId));
        if (lb?.submittedAt) timeB = new Date(lb.submittedAt).getTime();
      }

      if (timeA <= timeB) {
        winnerId = entryA.userId;
        loserId = entryB.userId;
        winnerScore = entryA.finalScore;
        loserScore = entryB.finalScore;
      } else {
        winnerId = entryB.userId;
        loserId = entryA.userId;
        winnerScore = entryB.finalScore;
        loserScore = entryA.finalScore;
      }
    }

    await db.insert(h2hResultsTable).values({
      sessionId: session.id,
      winnerUserId: winnerId,
      loserUserId: loserId,
      winnerScore,
      loserScore,
      isForfeit,
    });
    h2hResultsWritten++;
  }

  // 4. Rebuild league standings for all affected leagues
  let leaguesRebuilt = 0;

  for (const leagueId of affectedLeagueIds) {
    const members = await db
      .select({ userId: leagueMembersTable.userId })
      .from(leagueMembersTable)
      .where(eq(leagueMembersTable.leagueId, leagueId));

    const memberIds = members.map((m) => m.userId);

    // All sessions for this league (all time, not just this slate)
    const allLeagueSessions = await db
      .select({ id: gameSessionsTable.id })
      .from(gameSessionsTable)
      .where(
        and(
          eq(gameSessionsTable.leagueId, leagueId),
          eq(gameSessionsTable.type, "league")
        )
      );

    const allLeagueSessionIds = allLeagueSessions.map((s) => s.id);

    // All h2h_results for this league ordered by session id (proxy for chronological)
    let allH2h: Array<{
      id: number;
      sessionId: number;
      winnerUserId: number | null;
      loserUserId: number | null;
      winnerScore: string | null;
      loserScore: string | null;
      isForfeit: boolean;
    }> = [];

    if (allLeagueSessionIds.length > 0) {
      allH2h = await db
        .select()
        .from(h2hResultsTable)
        .where(inArray(h2hResultsTable.sessionId, allLeagueSessionIds))
        .orderBy(asc(h2hResultsTable.sessionId));
    }

    // All bye entries for this league
    let byeEntries: Array<{ userId: number }> = [];
    if (allLeagueSessionIds.length > 0) {
      byeEntries = await db
        .select({ userId: gameSessionEntriesTable.userId })
        .from(gameSessionEntriesTable)
        .where(
          and(
            inArray(gameSessionEntriesTable.sessionId, allLeagueSessionIds),
            eq(gameSessionEntriesTable.isBye, true)
          )
        );
    }

    // Accumulate per-user standings
    const standingsMap = new Map<
      number,
      { wins: number; losses: number; byes: number; forfeitsReceived: number; totalScore: number; results: Array<"win" | "loss"> }
    >();

    for (const uid of memberIds) {
      standingsMap.set(uid, { wins: 0, losses: 0, byes: 0, forfeitsReceived: 0, totalScore: 0, results: [] });
    }

    for (const result of allH2h) {
      // Double no-show — no record awarded
      if (result.winnerUserId === null && result.loserUserId === null) continue;

      if (result.winnerUserId != null) {
        const s = standingsMap.get(result.winnerUserId);
        if (s) {
          s.wins++;
          if (result.isForfeit) s.forfeitsReceived++;
          if (result.winnerScore) s.totalScore += parseFloat(result.winnerScore);
          s.results.push("win");
        }
      }

      if (result.loserUserId != null) {
        const s = standingsMap.get(result.loserUserId);
        if (s) {
          s.losses++;
          if (result.loserScore) s.totalScore += parseFloat(result.loserScore);
          s.results.push("loss");
        }
      }
    }

    for (const bye of byeEntries) {
      const s = standingsMap.get(bye.userId);
      if (s) s.byes++;
    }

    // Delete and rebuild standings
    await db.delete(leagueStandingsTable).where(eq(leagueStandingsTable.leagueId, leagueId));

    const standingsRows = memberIds.map((uid) => {
      const s = standingsMap.get(uid) ?? { wins: 0, losses: 0, byes: 0, forfeitsReceived: 0, totalScore: 0, results: [] };
      return {
        leagueId,
        userId: uid,
        wins: s.wins,
        losses: s.losses,
        byes: s.byes,
        forfeitsReceived: s.forfeitsReceived,
        totalScore: s.totalScore.toFixed(2),
        currentStreak: computeStreak(s.results),
      };
    });

    if (standingsRows.length > 0) {
      await db.insert(leagueStandingsTable).values(standingsRows);
    }

    leaguesRebuilt++;
  }

  logger.info({ slateId, entriesScored, h2hResultsWritten, leaguesRebuilt }, "ResolutionJob: complete");
  return { entriesScored, h2hResultsWritten, leaguesRebuilt };
}
