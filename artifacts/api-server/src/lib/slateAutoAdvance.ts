/**
 * slateAutoAdvance.ts
 *
 * Detects when all games in a slate have reached "final" status and
 * automatically runs the resolution job to close out H2H matchups:
 *   - writes h2h_results based on final lineup totalScore values
 *   - rebuilds league_standings atomically
 *   - marks game_sessions as "final" so the check is idempotent
 *
 * This module is called at the end of each StatIngestionService poll cycle
 * so resolution fires as soon as the last game in a slate goes final.
 */

import { db } from "@workspace/db";
import {
  slatesTable,
  gamesTable,
  gameSessionsTable,
} from "@workspace/db";
import { eq, inArray, ne } from "drizzle-orm";
import { logger } from "./logger";
import { runResolutionJob } from "./slateResolutionJob";

/**
 * Inspect every slate that has at least one non-final game_session (meaning
 * the lock job ran for that slate but resolution hasn't happened yet).
 * For each such slate, if ALL of its games are "final" the resolution job is
 * run and the sessions are marked "final" to prevent duplicate runs.
 *
 * Returns the IDs of every slate that was successfully resolved this call.
 */
export async function checkAndResolveCompletedSlates(): Promise<number[]> {
  // Find slates that have sessions but haven't been fully resolved yet.
  const pendingSessionRows = await db
    .select({ slateId: gameSessionsTable.slateId })
    .from(gameSessionsTable)
    .where(ne(gameSessionsTable.status, "final"));

  if (pendingSessionRows.length === 0) {
    return [];
  }

  const slateIds = [...new Set(pendingSessionRows.map((r) => r.slateId))];

  // Load the game-ID lists for all candidate slates in one query.
  const slateRows = await db
    .select({ id: slatesTable.id, gameIds: slatesTable.gameIds })
    .from(slatesTable)
    .where(inArray(slatesTable.id, slateIds));

  const resolvedSlateIds: number[] = [];

  for (const slate of slateRows) {
    const gameIds = (slate.gameIds ?? []) as number[];

    // A slate with no games can't be "final" — skip.
    if (gameIds.length === 0) continue;

    // Load the status of every game in this slate.
    const gameRows = await db
      .select({ id: gamesTable.id, status: gamesTable.status })
      .from(gamesTable)
      .where(inArray(gamesTable.id, gameIds));

    // Guard: every game referenced by the slate must be present in the DB and
    // every one must be "final". If any game ID is missing we conservatively
    // skip — a slate with dangling game references isn't safely resolvable.
    if (gameRows.length === 0 || gameRows.length !== gameIds.length) continue;
    const allFinal = gameRows.every((g) => g.status === "final");
    if (!allFinal) continue;

    logger.info(
      { slateId: slate.id, gameCount: gameIds.length },
      "AutoAdvance: all games final — running resolution job"
    );

    try {
      const { entriesScored, h2hResultsWritten, leaguesRebuilt } =
        await runResolutionJob(slate.id);

      // Mark all sessions for this slate as "final" so we don't re-run.
      await db
        .update(gameSessionsTable)
        .set({ status: "final" })
        .where(eq(gameSessionsTable.slateId, slate.id));

      resolvedSlateIds.push(slate.id);

      logger.info(
        { slateId: slate.id, entriesScored, h2hResultsWritten, leaguesRebuilt },
        "AutoAdvance: slate resolved"
      );
    } catch (err) {
      logger.error({ err, slateId: slate.id }, "AutoAdvance: resolution job failed");
    }
  }

  return resolvedSlateIds;
}
