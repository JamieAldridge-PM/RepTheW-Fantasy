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
  leagueMatchupSchedulesTable,
} from "@workspace/db";
import { eq, and, inArray, asc } from "drizzle-orm";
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

// ─── Types for pre-computed write payloads ────────────────────────────────────

interface EntryScoreUpdate {
  entryId: number;
  finalScore: string | null;
}

interface GlobalRankUpdate {
  entryId: number;
  userId: number;
  rank: number;
  finalScore: string;
  weekOf: string;
}

type H2hPayload = {
  sessionId: number;
  winnerUserId: number | null;
  loserUserId: number | null;
  winnerScore: string | null;
  loserScore: string | null;
  isForfeit: boolean;
} | null; // null = bye session (no row)

interface LeagueStandingRow {
  leagueId: number;
  userId: number;
  wins: number;
  losses: number;
  byes: number;
  forfeitsReceived: number;
  totalScore: string;
  currentStreak: number;
}

// ─── Main export ─────────────────────────────────────────────────────────────

export async function runResolutionJob(slateId: number): Promise<{
  entriesScored: number;
  h2hResultsWritten: number;
  leaguesRebuilt: number;
}> {
  logger.info({ slateId }, "ResolutionJob: starting");

  // ── Phase 1: Reads (no DB mutations) ─────────────────────────────────────

  const slateRows = await db
    .select({ gameDate: slatesTable.gameDate })
    .from(slatesTable)
    .where(eq(slatesTable.id, slateId));

  if (slateRows.length === 0) throw new Error(`Slate ${slateId} not found`);
  const weekOf = getWeekOf(slateRows[0].gameDate);

  const sessions = await db
    .select()
    .from(gameSessionsTable)
    .where(eq(gameSessionsTable.slateId, slateId));

  if (sessions.length === 0) {
    logger.warn({ slateId }, "ResolutionJob: no sessions found — run lock job first");
    return { entriesScored: 0, h2hResultsWritten: 0, leaguesRebuilt: 0 };
  }

  const sessionIds = sessions.map((s) => s.id);

  const allEntries = await db
    .select()
    .from(gameSessionEntriesTable)
    .where(inArray(gameSessionEntriesTable.sessionId, sessionIds));

  // Lineup score lookup
  const lineupIds = allEntries
    .map((e) => e.lineupId)
    .filter((id): id is number => id != null);

  const lineupScoreMap = new Map<number, string>();
  const lineupSubmittedAtMap = new Map<number, number>(); // for tie-breaking

  if (lineupIds.length > 0) {
    const lineupRows = await db
      .select({ id: lineupsTable.id, totalScore: lineupsTable.totalScore, submittedAt: lineupsTable.submittedAt })
      .from(lineupsTable)
      .where(inArray(lineupsTable.id, lineupIds));
    for (const l of lineupRows) {
      if (l.totalScore != null) lineupScoreMap.set(l.id, l.totalScore);
      if (l.submittedAt != null) lineupSubmittedAtMap.set(l.id, new Date(l.submittedAt).getTime());
    }
  }

  // ── Compute entry score updates ──────────────────────────────────────────

  const entryScoreUpdates: EntryScoreUpdate[] = [];
  let entriesScored = 0;

  for (const entry of allEntries) {
    if (entry.isBye) continue;
    const score = entry.lineupId != null ? (lineupScoreMap.get(entry.lineupId) ?? null) : null;
    entryScoreUpdates.push({ entryId: entry.id, finalScore: score });
    if (score != null) entriesScored++;
  }

  // Build a scored-entries view (merging computed finalScores in memory so we
  // don't need a second round-trip after the update).
  const scoredEntryMap = new Map(allEntries.map((e) => [e.id, { ...e, finalScore: e.finalScore }]));
  for (const u of entryScoreUpdates) {
    const entry = scoredEntryMap.get(u.entryId);
    if (entry) entry.finalScore = u.finalScore;
  }
  const scoredEntries = Array.from(scoredEntryMap.values());

  const entriesBySession = new Map<number, typeof scoredEntries>();
  for (const e of scoredEntries) {
    const arr = entriesBySession.get(e.sessionId) ?? [];
    arr.push(e);
    entriesBySession.set(e.sessionId, arr);
  }

  // ── Compute global ranking updates ──────────────────────────────────────

  const globalRankUpdates: GlobalRankUpdate[] = [];
  const globalSession = sessions.find((s) => s.type === "global" && s.pairHash == null);
  if (globalSession) {
    const globalEntries = (entriesBySession.get(globalSession.id) ?? [])
      .filter((e) => !e.isBye && e.finalScore != null)
      .sort((a, b) => parseFloat(b.finalScore!) - parseFloat(a.finalScore!));

    const scores = globalEntries.map((e) => parseFloat(e.finalScore!));
    const ranks = computeDenseRanks(scores);
    globalEntries.forEach((e, i) => {
      globalRankUpdates.push({ entryId: e.id, userId: e.userId, rank: ranks[i], finalScore: e.finalScore!, weekOf });
    });
  }

  // ── Compute H2H result payloads ──────────────────────────────────────────

  const leagueSessions = sessions.filter((s) => s.type === "league" && s.leagueId != null);
  const h2hPayloads: H2hPayload[] = [];
  let h2hResultsWritten = 0;
  const affectedLeagueIds = new Set<number>();

  for (const session of leagueSessions) {
    if (session.leagueId == null) continue;
    affectedLeagueIds.add(session.leagueId);

    const sessionEntries = entriesBySession.get(session.id) ?? [];
    const byeEntry = sessionEntries.find((e) => e.isBye);

    if (byeEntry) {
      h2hPayloads.push(null); // bye — no h2h row
      continue;
    }

    const playingEntries = sessionEntries.filter((e) => !e.isBye);
    if (playingEntries.length < 2) {
      h2hPayloads.push(null);
      continue;
    }

    const [entryA, entryB] = playingEntries;
    const scoreA = entryA.finalScore != null ? parseFloat(entryA.finalScore) : null;
    const scoreB = entryB.finalScore != null ? parseFloat(entryB.finalScore) : null;

    if (scoreA === null && scoreB === null) {
      h2hPayloads.push({ sessionId: session.id, winnerUserId: null, loserUserId: null, winnerScore: null, loserScore: null, isForfeit: false });
      h2hResultsWritten++;
      continue;
    }

    let winnerId: number | null;
    let loserId: number | null;
    let winnerScore: string | null;
    let loserScore: string | null;
    let isForfeit = false;

    if (scoreA === null) {
      winnerId = entryB.userId; loserId = entryA.userId;
      winnerScore = entryB.finalScore; loserScore = null; isForfeit = true;
    } else if (scoreB === null) {
      winnerId = entryA.userId; loserId = entryB.userId;
      winnerScore = entryA.finalScore; loserScore = null; isForfeit = true;
    } else if (scoreA > scoreB) {
      winnerId = entryA.userId; loserId = entryB.userId;
      winnerScore = entryA.finalScore; loserScore = entryB.finalScore;
    } else if (scoreB > scoreA) {
      winnerId = entryB.userId; loserId = entryA.userId;
      winnerScore = entryB.finalScore; loserScore = entryA.finalScore;
    } else {
      // Tie — break by submission time (earlier submission wins).
      // submittedAt is already loaded into lineupSubmittedAtMap above.
      const timeA = entryA.lineupId != null ? (lineupSubmittedAtMap.get(entryA.lineupId) ?? Infinity) : Infinity;
      const timeB = entryB.lineupId != null ? (lineupSubmittedAtMap.get(entryB.lineupId) ?? Infinity) : Infinity;

      if (timeA <= timeB) {
        winnerId = entryA.userId; loserId = entryB.userId;
        winnerScore = entryA.finalScore; loserScore = entryB.finalScore;
      } else {
        winnerId = entryB.userId; loserId = entryA.userId;
        winnerScore = entryB.finalScore; loserScore = entryA.finalScore;
      }
    }

    h2hPayloads.push({ sessionId: session.id, winnerUserId: winnerId, loserUserId: loserId, winnerScore, loserScore, isForfeit });
    h2hResultsWritten++;
  }

  // ── Compute standings for all affected leagues ───────────────────────────

  const leagueStandingRows = new Map<number, LeagueStandingRow[]>();

  for (const leagueId of affectedLeagueIds) {
    const members = await db
      .select({ userId: leagueMembersTable.userId })
      .from(leagueMembersTable)
      .where(eq(leagueMembersTable.leagueId, leagueId));

    const memberIds = members.map((m) => m.userId);

    const allLeagueSessions = await db
      .select({ id: gameSessionsTable.id })
      .from(gameSessionsTable)
      .where(and(eq(gameSessionsTable.leagueId, leagueId), eq(gameSessionsTable.type, "league")));

    const allLeagueSessionIds = allLeagueSessions.map((s) => s.id);

    let allH2h: Array<{
      id: number; sessionId: number; winnerUserId: number | null;
      loserUserId: number | null; winnerScore: string | null; loserScore: string | null; isForfeit: boolean;
    }> = [];

    if (allLeagueSessionIds.length > 0) {
      const existingH2h = await db
        .select()
        .from(h2hResultsTable)
        .where(inArray(h2hResultsTable.sessionId, allLeagueSessionIds))
        .orderBy(asc(h2hResultsTable.sessionId));

      // Merge: replace existing rows for sessions being rewritten with in-memory values.
      const sessionIdsBeingRewritten = new Set(leagueSessions.map((s) => s.id));
      const mergedH2h = existingH2h.filter((r) => !sessionIdsBeingRewritten.has(r.sessionId));

      for (const payload of h2hPayloads) {
        if (payload === null) continue;
        if (!allLeagueSessionIds.includes(payload.sessionId)) continue;
        mergedH2h.push({ id: 0, ...payload });
      }

      allH2h = mergedH2h.sort((a, b) => a.sessionId - b.sessionId);
    }

    let byeEntries: Array<{ userId: number }> = [];
    if (allLeagueSessionIds.length > 0) {
      byeEntries = await db
        .select({ userId: gameSessionEntriesTable.userId })
        .from(gameSessionEntriesTable)
        .where(and(inArray(gameSessionEntriesTable.sessionId, allLeagueSessionIds), eq(gameSessionEntriesTable.isBye, true)));
    }

    const standingsMap = new Map<
      number,
      { wins: number; losses: number; byes: number; forfeitsReceived: number; totalScore: number; results: Array<"win" | "loss"> }
    >();
    for (const uid of memberIds) {
      standingsMap.set(uid, { wins: 0, losses: 0, byes: 0, forfeitsReceived: 0, totalScore: 0, results: [] });
    }

    for (const result of allH2h) {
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

    leagueStandingRows.set(
      leagueId,
      memberIds.map((uid) => {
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
      })
    );
  }

  // ── Phase 2: Writes — all inside a single transaction ────────────────────

  await db.transaction(async (tx) => {
    // 1. Stamp finalScores onto session entries
    for (const u of entryScoreUpdates) {
      await tx
        .update(gameSessionEntriesTable)
        .set({ finalScore: u.finalScore })
        .where(eq(gameSessionEntriesTable.id, u.entryId));
    }

    // 2. Global ranking + leaderboard entries
    for (const gr of globalRankUpdates) {
      await tx
        .update(gameSessionEntriesTable)
        .set({ rank: gr.rank })
        .where(eq(gameSessionEntriesTable.id, gr.entryId));

      await tx
        .delete(leaderboardEntriesTable)
        .where(
          and(
            eq(leaderboardEntriesTable.userId, gr.userId),
            eq(leaderboardEntriesTable.scope, "global"),
            eq(leaderboardEntriesTable.weekOf, gr.weekOf)
          )
        );

      await tx.insert(leaderboardEntriesTable).values({
        userId: gr.userId,
        leagueId: null,
        scope: "global",
        totalScore: gr.finalScore,
        rank: gr.rank,
        weekOf: gr.weekOf,
      });
    }

    // 3. H2H results (delete-then-insert per session, idempotent)
    for (let i = 0; i < leagueSessions.length; i++) {
      const session = leagueSessions[i];
      const payload = h2hPayloads[i];

      await tx.delete(h2hResultsTable).where(eq(h2hResultsTable.sessionId, session.id));

      if (payload !== null) {
        await tx.insert(h2hResultsTable).values({
          sessionId: payload.sessionId,
          winnerUserId: payload.winnerUserId,
          loserUserId: payload.loserUserId,
          winnerScore: payload.winnerScore,
          loserScore: payload.loserScore,
          isForfeit: payload.isForfeit,
        });
      }
    }

    // 4. Standings rebuild (delete-then-insert per league)
    for (const [leagueId, rows] of leagueStandingRows) {
      await tx.delete(leagueStandingsTable).where(eq(leagueStandingsTable.leagueId, leagueId));
      if (rows.length > 0) {
        await tx.insert(leagueStandingsTable).values(rows);
      }
    }

    // 5. Advance schedule: mark any remaining unplayed rows for this slate as
    //    isPlayed=true. The lock job should have already set these, but this
    //    acts as a safety net in case the lock job was interrupted.
    await tx
      .update(leagueMatchupSchedulesTable)
      .set({ isPlayed: true })
      .where(
        and(
          eq(leagueMatchupSchedulesTable.slateId, slateId),
          eq(leagueMatchupSchedulesTable.isPlayed, false)
        )
      );
  });

  const leaguesRebuilt = leagueStandingRows.size;
  logger.info({ slateId, entriesScored, h2hResultsWritten, leaguesRebuilt }, "ResolutionJob: complete");
  return { entriesScored, h2hResultsWritten, leaguesRebuilt };
}
