/**
 * Unit tests for dbStartupMigrations.ts
 *
 * MOCKS:
 * - `@workspace/db`: pool.connect() returns a fake PoolClient whose query()
 *   method is a vitest mock. Each test programs query responses in the order
 *   the migration issues them.
 * - `./logger`: no-op stubs
 *
 * Tests cover:
 * 1. No-duplicate case: canonical-wins policy is a no-op (idempotent)
 * 2. Single duplicate pair: score_events, stat_lines, picks deleted for the
 *    duplicate game; canonical game's records untouched
 * 3. Multiple duplicate pairs: each is consolidated independently
 * 4. Rollback on error: transaction is rolled back when a query throws
 *
 * The "canonical-wins policy" semantics verified here:
 *   - score_events tied to duplicate stat lines are deleted first
 *   - player_stat_lines for the duplicate game are deleted
 *   - lineup_picks for the duplicate game are deleted
 *   - slates.game_ids JSONB is updated to replace duplicate → canonical ID
 *   - duplicate game rows are deleted last
 *   - the partial unique index is (re)created
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Mock @workspace/db BEFORE any imports that use it
// ---------------------------------------------------------------------------

const mockClient = {
  query: vi.fn(),
  release: vi.fn(),
};

vi.mock("@workspace/db", () => ({
  pool: {
    connect: vi.fn().mockResolvedValue(mockClient),
  },
}));

vi.mock("./logger", () => ({
  logger: {
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

// ---------------------------------------------------------------------------
// Imports AFTER mocks
// ---------------------------------------------------------------------------

const { pool } = await import("@workspace/db");
const { runStartupMigrations } = await import("./dbStartupMigrations");

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Queue sequential mock return values for client.query().
 * Each call to query() consumes the next value in the array.
 */
function setupQuerySequence(responses: unknown[]) {
  let call = 0;
  vi.mocked(mockClient.query).mockImplementation(async () => {
    const resp = responses[call] ?? { rows: [] };
    call++;
    return resp;
  });
}

/** Collect all SQL texts passed to client.query() across a run. */
function capturedSQL(): string[] {
  return vi.mocked(mockClient.query).mock.calls.map((args) => {
    const first = args[0] as string;
    return first.trim().split(/\s+/).slice(0, 3).join(" ").toUpperCase();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(pool.connect).mockResolvedValue(mockClient as never);
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("runStartupMigrations()", () => {
  // -------------------------------------------------------------------------
  // 1. No duplicates — idempotent no-op
  // -------------------------------------------------------------------------
  it("is a no-op (no deletes) when there are no duplicate game rows", async () => {
    setupQuerySequence([
      { rows: [] },              // BEGIN
      { rows: [] },              // find-duplicates SELECT → no duplicates
      { rows: [] },              // DROP INDEX IF EXISTS
      { rows: [] },              // CREATE UNIQUE INDEX
      { rows: [] },              // add username_onboarded
      { rows: [] },              // COMMIT
    ]);

    await runStartupMigrations();

    const sqls = capturedSQL();
    expect(sqls).toContain("BEGIN");
    expect(sqls).toContain("COMMIT");
    // No DELETE statements when there are no duplicates
    expect(sqls.filter((s) => s.startsWith("WITH DELETED"))).toHaveLength(0);
    expect(sqls.filter((s) => s.startsWith("DELETE FROM"))).toHaveLength(0);
    expect(mockClient.release).toHaveBeenCalledOnce();
  });

  // -------------------------------------------------------------------------
  // 2. Single duplicate pair — canonical-wins, child records deleted
  // -------------------------------------------------------------------------
  it("deletes score_events, stat_lines, picks for the duplicate game but not the canonical", async () => {
    // Simulate: game id=1 (canonical) and game id=2 (duplicate) share external_id "ext-42"
    setupQuerySequence([
      { rows: [] },                                                        // BEGIN
      { rows: [{ canonical_id: 1, duplicate_id: 2 }] },                  // find-duplicates
      { rows: [{ count: "2" }] },                                         // delete score_events CTE
      { rows: [{ count: "1" }] },                                         // delete player_stat_lines CTE
      { rows: [{ count: "1" }] },                                         // delete lineup_picks CTE
      { rows: [] },                                                        // update slates game_ids
      { rows: [{ id: 2 }] },                                              // delete duplicate game
      { rows: [] },                                                        // DROP INDEX IF EXISTS
      { rows: [] },                                                        // CREATE UNIQUE INDEX
      { rows: [] },                                                        // add username_onboarded
      { rows: [] },                                                        // COMMIT
    ]);

    await runStartupMigrations();

    // Verify all 5 child-record / game cleanup steps ran
    const allSQL = vi.mocked(mockClient.query).mock.calls.map(
      (args) => String(args[0])
    );

    // score_events deleted before stat_lines (parent-before-child FK order).
    // Use targeted patterns: the score_events CTE contains "DELETE FROM score_events";
    // the stat_lines CTE starts its DELETE on "player_stat_lines WHERE game_id".
    const seIdx = allSQL.findIndex((s) => s.includes("DELETE FROM score_events"));
    // The stat_lines CTE SQL also mentions player_stat_lines in the score_events
    // subquery; match on the primary DELETE target of the second CTE specifically.
    const slIdx = allSQL.findIndex((s) =>
      s.includes("DELETE FROM player_stat_lines WHERE game_id")
    );
    const lpIdx = allSQL.findIndex((s) =>
      s.includes("DELETE FROM lineup_picks WHERE game_id")
    );
    const slateIdx = allSQL.findIndex((s) => s.includes("UPDATE slates"));
    const gameDeleteIdx = allSQL.findIndex((s) =>
      s.startsWith("DELETE FROM games")
    );
    const indexIdx = allSQL.findIndex((s) =>
      s.includes("CREATE UNIQUE INDEX")
    );

    expect(seIdx).toBeGreaterThanOrEqual(0);
    expect(slIdx).toBeGreaterThanOrEqual(0);
    expect(seIdx).toBeLessThan(slIdx);
    expect(slIdx).toBeLessThan(lpIdx);
    expect(lpIdx).toBeLessThan(slateIdx);
    expect(slateIdx).toBeLessThan(gameDeleteIdx);
    expect(gameDeleteIdx).toBeLessThan(indexIdx);

    // Duplicate game id (2) is passed to the delete queries; canonical (1) is NOT.
    // The SQL is called as query(sql, [dupIds]) so args[1][0] is the dupIds array.
    const gameDeleteCall = vi.mocked(mockClient.query).mock.calls.find(
      (args) => String(args[0]).startsWith("DELETE FROM games")
    );
    const dupIdsArg = gameDeleteCall?.[1]?.[0] as number[];
    expect(dupIdsArg).toContain(2);
    expect(dupIdsArg).not.toContain(1);

    expect(mockClient.release).toHaveBeenCalledOnce();
  });

  // -------------------------------------------------------------------------
  // 3. Multiple duplicate pairs — each is consolidated
  // -------------------------------------------------------------------------
  it("consolidates multiple duplicate pairs in one migration run", async () => {
    // external_id "ext-A": ids 10 (canonical), 11, 12 → two duplicate pairs
    // external_id "ext-B": ids 20 (canonical), 21 → one duplicate pair
    setupQuerySequence([
      { rows: [] },                                              // BEGIN
      {
        rows: [
          { canonical_id: 10, duplicate_id: 11 },
          { canonical_id: 10, duplicate_id: 12 },
          { canonical_id: 20, duplicate_id: 21 },
        ],
      },                                                         // find-duplicates
      { rows: [{ count: "5" }] },                              // delete score_events
      { rows: [{ count: "3" }] },                              // delete stat_lines
      { rows: [{ count: "2" }] },                              // delete lineup_picks
      { rows: [] },                                             // update slates for id=11
      { rows: [] },                                             // update slates for id=12
      { rows: [] },                                             // update slates for id=21
      { rows: [{ id: 11 }, { id: 12 }, { id: 21 }] },        // delete duplicate games
      { rows: [] },                                             // DROP INDEX IF EXISTS
      { rows: [] },                                             // CREATE UNIQUE INDEX
      { rows: [] },                                             // add username_onboarded
      { rows: [] },                                             // COMMIT
    ]);

    await runStartupMigrations();

    // Verify the array passed to the batch-delete queries includes all three duplicate IDs
    const statLineDeleteCall = vi.mocked(mockClient.query).mock.calls.find(
      (args) =>
        String(args[0]).includes("player_stat_lines") &&
        String(args[0]).includes("DELETE")
    );
    expect(statLineDeleteCall?.[1]?.[0]).toContain(11);
    expect(statLineDeleteCall?.[1]?.[0]).toContain(12);
    expect(statLineDeleteCall?.[1]?.[0]).toContain(21);

    // Three separate slate-update calls, one per duplicate pair
    const slateUpdateCalls = vi.mocked(mockClient.query).mock.calls.filter(
      (args) => String(args[0]).includes("UPDATE slates")
    );
    expect(slateUpdateCalls).toHaveLength(3);

    expect(mockClient.release).toHaveBeenCalledOnce();
  });

  // -------------------------------------------------------------------------
  // 4. Error during migration — transaction rolled back
  // -------------------------------------------------------------------------
  it("rolls back the transaction and re-throws when a query fails", async () => {
    const boom = new Error("DB connection reset");
    vi.mocked(mockClient.query).mockImplementationOnce(async () => ({ rows: [] })) // BEGIN
      .mockImplementationOnce(async () => { throw boom; });                         // find-duplicates → throws

    await expect(runStartupMigrations()).rejects.toThrow("DB connection reset");

    // ROLLBACK must have been issued
    const allSQL = vi.mocked(mockClient.query).mock.calls.map((args) =>
      String(args[0]).trim().toUpperCase()
    );
    expect(allSQL).toContain("ROLLBACK");
    // COMMIT must NOT have been issued
    expect(allSQL).not.toContain("COMMIT");
    expect(mockClient.release).toHaveBeenCalledOnce();
  });

  // -------------------------------------------------------------------------
  // 5. Partial unique index is always (re)created — even when no duplicates
  // -------------------------------------------------------------------------
  it("always drops and recreates the partial unique index", async () => {
    setupQuerySequence([
      { rows: [] }, // BEGIN
      { rows: [] }, // find-duplicates (none)
      { rows: [] }, // DROP INDEX IF EXISTS
      { rows: [] }, // CREATE UNIQUE INDEX
      { rows: [] }, // add username_onboarded
      { rows: [] }, // COMMIT
    ]);

    await runStartupMigrations();

    const allSQL = vi.mocked(mockClient.query).mock.calls.map((args) =>
      String(args[0])
    );
    expect(allSQL.some((s) => s.includes("DROP INDEX IF EXISTS games_external_id_unique"))).toBe(true);
    expect(allSQL.some((s) => s.includes("CREATE UNIQUE INDEX"))).toBe(true);
    expect(allSQL.some((s) => s.includes("games_external_id_unique"))).toBe(true);
  });

  it("always adds the durable username-onboarding column idempotently", async () => {
    setupQuerySequence([
      { rows: [] }, // BEGIN
      { rows: [] }, // find-duplicates (none)
      { rows: [] }, // DROP INDEX IF EXISTS
      { rows: [] }, // CREATE UNIQUE INDEX
      { rows: [] }, // add username_onboarded
      { rows: [] }, // COMMIT
    ]);

    await runStartupMigrations();

    const allSQL = vi.mocked(mockClient.query).mock.calls.map((args) =>
      String(args[0])
    );
    expect(
      allSQL.some(
        (sql) =>
          sql.includes("ADD COLUMN IF NOT EXISTS username_onboarded") &&
          sql.includes("BOOLEAN NOT NULL DEFAULT TRUE")
      )
    ).toBe(true);
  });
});
