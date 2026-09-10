import { pool } from "@workspace/db";
import { logger } from "./logger";

/**
 * Idempotent startup migrations.
 *
 * Runs on every server boot inside a single transaction before the HTTP
 * server starts accepting traffic. Each step is safe to re-run.
 *
 * The client type is inferred from pool.connect() to avoid a direct `pg`
 * package import in this workspace package.
 *
 * ## Duplicate-game consolidation — canonical-wins policy
 *
 * Before the partial unique index on `games.external_id` was enforced, a
 * race between two concurrent import runs could produce two `games` rows
 * with the same `external_id`. Both rows may have accumulated child records
 * (player_stat_lines, lineup_picks, score_events) independently.
 *
 * REMAPPING child record FKs from the duplicate → canonical would double the
 * stat lines and picks for the canonical game, corrupting live scores and
 * fantasy totals. Instead we use a strict canonical-wins policy:
 *
 *   - The game row with the LOWEST id for a given external_id is canonical.
 *   - Child records (stat lines, score events, picks) tied to every
 *     higher-id duplicate are deleted, not remapped.
 *   - Slate game_ids JSONB arrays are updated to replace duplicate IDs with
 *     the canonical ID (and deduplicated), since slates reference game IDs
 *     by value, not by FK.
 *   - The duplicate game rows are then deleted.
 *
 * The canonical game's own child records are untouched; fresh stat ingestion
 * and pick submission will continue to target it going forward.
 */
export async function runStartupMigrations(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // ------------------------------------------------------------------
    // Step 1: Identify duplicate game rows (same non-null external_id,
    //         lowest id per group is canonical).
    // ------------------------------------------------------------------

    const dupResult = await client.query<{
      canonical_id: number;
      duplicate_id: number;
    }>(`
      WITH ranked AS (
        SELECT
          id,
          MIN(id) OVER (PARTITION BY external_id) AS canonical_id,
          ROW_NUMBER() OVER (PARTITION BY external_id ORDER BY id) AS rn
        FROM games
        WHERE external_id IS NOT NULL
      )
      SELECT canonical_id, id AS duplicate_id
      FROM ranked
      WHERE rn > 1
    `);

    const pairs = dupResult.rows;

    if (pairs.length > 0) {
      logger.warn(
        { pairs },
        "StartupMigrations: found duplicate game rows — consolidating using canonical-wins policy"
      );

      const dupIds = pairs.map((p) => p.duplicate_id);

      // ------------------------------------------------------------------
      // Step 2: Delete child records tied to duplicate game IDs.
      //
      // Canonical-wins: we delete, not remap. Remapping would attach both
      // sets of child records to the canonical game, causing doubled stat
      // totals and pick counts in scoring queries.
      // ------------------------------------------------------------------

      // 2a. score_events reference player_stat_lines (not games directly);
      //     they must be deleted before their parent stat lines can be removed.
      const seResult = await client.query<{ count: string }>(
        `WITH deleted AS (
           DELETE FROM score_events
           WHERE player_stat_line_id IN (
             SELECT id FROM player_stat_lines WHERE game_id = ANY($1::int[])
           )
           RETURNING id
         )
         SELECT COUNT(*) AS count FROM deleted`,
        [dupIds]
      );
      logger.info(
        { deletedScoreEvents: Number(seResult.rows[0]?.count ?? 0) },
        "StartupMigrations: deleted score_events for duplicate games"
      );

      // 2b. player_stat_lines for duplicate games
      const slResult = await client.query<{ count: string }>(
        `WITH deleted AS (
           DELETE FROM player_stat_lines WHERE game_id = ANY($1::int[])
           RETURNING id
         )
         SELECT COUNT(*) AS count FROM deleted`,
        [dupIds]
      );
      logger.info(
        { deletedStatLines: Number(slResult.rows[0]?.count ?? 0) },
        "StartupMigrations: deleted player_stat_lines for duplicate games"
      );

      // 2c. lineup_picks for duplicate games
      const lpResult = await client.query<{ count: string }>(
        `WITH deleted AS (
           DELETE FROM lineup_picks WHERE game_id = ANY($1::int[])
           RETURNING id
         )
         SELECT COUNT(*) AS count FROM deleted`,
        [dupIds]
      );
      logger.info(
        { deletedPicks: Number(lpResult.rows[0]?.count ?? 0) },
        "StartupMigrations: deleted lineup_picks for duplicate games"
      );

      // ------------------------------------------------------------------
      // Step 3: Update slates.game_ids JSONB arrays.
      //
      // Slates store game IDs by value (not FK), so we replace each
      // duplicate ID with the canonical ID and deduplicate the array.
      // ------------------------------------------------------------------
      for (const { canonical_id, duplicate_id } of pairs) {
        await client.query(
          `UPDATE slates
           SET game_ids = (
             SELECT COALESCE(
               (SELECT jsonb_agg(DISTINCT new_id ORDER BY new_id)
                FROM (
                  SELECT CASE WHEN val::int = $1 THEN $2 ELSE val::int END AS new_id
                  FROM jsonb_array_elements_text(game_ids) AS val
                ) sub),
               '[]'::jsonb
             )
           )
           WHERE game_ids @> to_jsonb($1::int)`,
          [duplicate_id, canonical_id]
        );
      }

      // ------------------------------------------------------------------
      // Step 4: Delete the now-orphaned duplicate game rows.
      // ------------------------------------------------------------------
      const gResult = await client.query<{ id: number }>(
        "DELETE FROM games WHERE id = ANY($1::int[]) RETURNING id",
        [dupIds]
      );
      logger.warn(
        { removedGameIds: gResult.rows.map((r) => r.id) },
        "StartupMigrations: removed duplicate game rows"
      );
    }

    // ------------------------------------------------------------------
    // Step 5: Enforce the partial unique index on games.external_id.
    //
    // DROP IF EXISTS is idempotent across both a non-partial index (from
    // a prior drizzle-kit push) and a partial index (from a prior run of
    // this migration).
    // ------------------------------------------------------------------
    await client.query("DROP INDEX IF EXISTS games_external_id_unique");
    await client.query(`
      CREATE UNIQUE INDEX games_external_id_unique
        ON games (external_id)
       WHERE external_id IS NOT NULL
    `);

    // ------------------------------------------------------------------
    // Step 6: Persist whether a phone user completed username onboarding.
    //
    // Existing accounts default to complete so only phone accounts created
    // after this feature was introduced are required to choose a username.
    // ------------------------------------------------------------------
    await client.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS username_onboarded BOOLEAN NOT NULL DEFAULT TRUE
    `);

    await client.query("COMMIT");
    logger.info("StartupMigrations: all migrations applied successfully");
  } catch (err) {
    await client.query("ROLLBACK");
    logger.error({ err }, "StartupMigrations: failed, rolled back");
    throw err;
  } finally {
    client.release();
  }
}
