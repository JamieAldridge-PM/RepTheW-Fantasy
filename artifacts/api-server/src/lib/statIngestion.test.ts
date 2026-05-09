/**
 * Unit tests for StatIngestionService in statIngestion.ts
 *
 * MOCKS USED IN THIS FILE:
 * - `@workspace/db`: The Drizzle `db` object and table exports are replaced with
 *   chainable stubs so no real database connection is made. Each chain object is
 *   thenable (has a `.then` property) so it can be awaited after either `.from()`
 *   or `.where()`, matching both usage patterns in the source code.
 * - `./upsertStatLines`: Replaced with a `vi.fn()` spy so we can verify it is
 *   called with the right arguments without touching the DB.
 * - `./logger`: Replaced with no-op stubs so test output stays clean.
 * - `./balldontlie`: `fetchWnbaGames` and `fetchWnbaBoxScores` are replaced with
 *   `vi.fn()` stubs so no real HTTP requests are made.
 *
 * IMPORTANT: The `bdlStatusMap` in statIngestion is keyed by `String(bdlGame.id)`,
 * which is the numeric BDL game ID cast to a string. For the status lookup in
 * `ingestGame` to succeed, `game.externalId` in the DB must equal
 * `String(bdlGame.id)`. Tests use purely numeric string external IDs (e.g. "1")
 * to match BDL game ids (e.g. 1).
 *
 * Each test calls `service.poll()` or `service.tick()` directly (accessed via
 * type cast to bypass private visibility) so we can await completion synchronously.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Mock @workspace/db BEFORE any imports that transitively use it
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => {
  const gamesTable = { status: "status", externalId: "externalId", tipOffAt: "tipOffAt", id: "id" };
  const playersTable = { id: "id", name: "name" };
  const playerStatLinesTable = { id: "id", playerId: "playerId", gameId: "gameId" };
  const lineupPicksTable = { lineupId: "lineupId", playerId: "playerId", gameId: "gameId", fantasyScore: "fantasyScore" };
  const lineupsTable = { id: "id", totalScore: "totalScore" };
  const scoreEventsTable = { playerStatLineId: "playerStatLineId" };

  const db = {
    select: vi.fn(),
    update: vi.fn(),
    insert: vi.fn(),
    delete: vi.fn(),
  };

  return { db, gamesTable, playersTable, playerStatLinesTable, lineupPicksTable, lineupsTable, scoreEventsTable };
});

vi.mock("./upsertStatLines", () => ({
  upsertStatLines: vi.fn().mockResolvedValue({ statLinesWritten: 1, lineupsUpdated: 0 }),
}));

vi.mock("./logger", () => ({
  logger: {
    info: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("./balldontlie", async (importOriginal) => {
  const original = await importOriginal<typeof import("./balldontlie")>();
  return {
    ...original,
    fetchWnbaGames: vi.fn(),
    fetchWnbaBoxScores: vi.fn(),
  };
});

// ---------------------------------------------------------------------------
// Imports AFTER mocks are registered
// ---------------------------------------------------------------------------
const { db } = await import("@workspace/db");
const { fetchWnbaGames, fetchWnbaBoxScores, BDLAuthError } = await import("./balldontlie");
const { upsertStatLines } = await import("./upsertStatLines");
const { StatIngestionService } = await import("./statIngestion");

// ---------------------------------------------------------------------------
// DB mock helpers
// ---------------------------------------------------------------------------

/**
 * Each call to db.select() returns the next response in the sequence.
 *
 * The chain supports both:
 *   await db.select().from(t).where(…)   (most queries)
 *   await db.select().from(t)            (allPlayers fetch — no .where)
 *
 * `.where()` returns a real resolved Promise so awaiting it yields the rows.
 * `.from()` is also made thenable (has `.then`) for the no-.where() case.
 */
function setupDbSelectSequence(responses: unknown[][]) {
  let call = 0;
  vi.mocked(db.select).mockImplementation(() => {
    const rows = responses[call] ?? [];
    call++;
    const resolved = Promise.resolve(rows);
    const fromObj = {
      where: vi.fn().mockReturnValue(resolved),
      then: (
        resolve: (v: unknown) => void,
        reject: (e: unknown) => void
      ) => resolved.then(resolve, reject),
    };
    return { from: vi.fn().mockReturnValue(fromObj) } as never;
  });
}

function setupDbUpdate() {
  const chain = {
    set: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue([]),
  };
  vi.mocked(db.update).mockReturnValue(chain as never);
}

// ---------------------------------------------------------------------------
// Game fixture
// ---------------------------------------------------------------------------

function makeGame(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    externalId: "1",
    status: "live",
    tipOffAt: new Date(),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("StatIngestionService", () => {
  let service: StatIngestionService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new StatIngestionService();
  });

  // -------------------------------------------------------------------------
  // poll() — no active games
  // -------------------------------------------------------------------------

  it("poll() exits early and makes no fetch calls when there are no active games", async () => {
    setupDbSelectSequence([[]]);

    await (service as unknown as { poll(): Promise<void> }).poll();

    expect(fetchWnbaGames).not.toHaveBeenCalled();
    expect(fetchWnbaBoxScores).not.toHaveBeenCalled();
    expect(upsertStatLines).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // poll() — one live game, fetchWnbaGames called with external ID
  // -------------------------------------------------------------------------

  it("poll() with one live game calls fetchWnbaGames with the external ID", async () => {
    // externalId "42" matches String(bdlGame.id) = "42"
    const game = makeGame({ id: 1, externalId: "42", status: "live" });

    // Only the initial active-games select is needed; bdlStatus lookup fails
    // harmlessly (key mismatch) so no further selects occur.
    setupDbSelectSequence([[game]]);

    vi.mocked(fetchWnbaGames).mockResolvedValueOnce([
      { id: 42, status: "live", home_score: 0, away_score: 0 },
    ]);
    vi.mocked(fetchWnbaBoxScores).mockResolvedValueOnce([]);

    await (service as unknown as { poll(): Promise<void> }).poll();

    expect(fetchWnbaGames).toHaveBeenCalledWith(["42"]);
  });

  // -------------------------------------------------------------------------
  // poll() — game status updated in DB when status changes
  // -------------------------------------------------------------------------

  it("poll() updates game status in DB when BDL reports a changed status", async () => {
    // externalId "1" == String(bdlGame.id 1) → map lookup succeeds
    const game = makeGame({ id: 1, externalId: "1", status: "live" });

    // Select calls:
    // 1. active games
    // 2. current game status (needed because bdlStatus is "final" which is live/final)
    setupDbSelectSequence([[game], [{ status: "live" }]]);
    setupDbUpdate();

    vi.mocked(fetchWnbaGames).mockResolvedValueOnce([
      { id: 1, status: "final", home_score: 90, away_score: 85 },
    ]);
    vi.mocked(fetchWnbaBoxScores).mockResolvedValueOnce([]);

    await (service as unknown as { poll(): Promise<void> }).poll();

    expect(db.update).toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // poll() — upsertStatLines called with mapped stat lines
  // -------------------------------------------------------------------------

  it("poll() calls upsertStatLines with mapped stat lines when stats are returned", async () => {
    const game = makeGame({ id: 1, externalId: "2", status: "live" });
    const bdlStat = {
      player: { id: 5, first_name: "Alyssa", last_name: "Thomas" },
      game: { id: 2, date: "2024-06-01", season: 2024 },
      pts: 15, reb: 7, ast: 4, stl: 2, blk: 1, turnover: 3, oreb: 2, fga: 10, fta: 4,
    };

    // fetchWnbaGames returns [] → bdlStatusMap is empty → game-status select is
    // skipped (bdlStatus = undefined). This simplifies the select sequence to:
    // 1. active games
    // 2. all players (for matching stat lines)
    setupDbSelectSequence([
      [game],
      [{ id: 100, name: "Alyssa Thomas" }],
    ]);

    vi.mocked(fetchWnbaGames).mockResolvedValueOnce([]);
    vi.mocked(fetchWnbaBoxScores).mockResolvedValueOnce([bdlStat]);

    await (service as unknown as { poll(): Promise<void> }).poll();

    expect(upsertStatLines).toHaveBeenCalledWith(
      1,
      expect.arrayContaining([
        expect.objectContaining({ playerId: 100, pts: 15, reb: 7 }),
      ])
    );
  });

  // -------------------------------------------------------------------------
  // poll() — unknown player is skipped, known player still upserted
  // -------------------------------------------------------------------------

  it("poll() skips stat lines for players with no local match", async () => {
    const game = makeGame({ id: 1, externalId: "3", status: "live" });
    const knownStat = {
      player: { id: 10, first_name: "Known", last_name: "Player" },
      game: { id: 3, date: "2024-06-01", season: 2024 },
      pts: 12, reb: 4, ast: 2, stl: 1, blk: 0, turnover: 1, oreb: 1, fga: 8, fta: 2,
    };
    const unknownStat = {
      player: { id: 99, first_name: "Ghost", last_name: "Player" },
      game: { id: 3, date: "2024-06-01", season: 2024 },
      pts: 5, reb: 2, ast: 0, stl: 0, blk: 0, turnover: 1, oreb: 0, fga: 4, fta: 1,
    };

    // fetchWnbaGames returns [] → bdlStatusMap empty → game-status select skipped.
    // Select sequence:
    // 1. active games
    // 2. all players (only "Known Player" is in the DB)
    setupDbSelectSequence([
      [game],
      [{ id: 10, name: "Known Player" }],
    ]);

    vi.mocked(fetchWnbaGames).mockResolvedValueOnce([]);
    vi.mocked(fetchWnbaBoxScores).mockResolvedValueOnce([knownStat, unknownStat]);

    await (service as unknown as { poll(): Promise<void> }).poll();

    const [, statLines] = vi.mocked(upsertStatLines).mock.calls[0]!;
    expect(statLines).toHaveLength(1);
    expect(statLines[0]).toMatchObject({ playerId: 10 });
  });

  // -------------------------------------------------------------------------
  // tick() — BDLAuthError sets lastRunErrorKind = "auth"
  // -------------------------------------------------------------------------

  it("tick() re-throws BDLAuthError and sets lastRunErrorKind to 'auth'", async () => {
    const game = makeGame({ externalId: "5", status: "live" });
    setupDbSelectSequence([[game]]);

    vi.mocked(fetchWnbaGames).mockRejectedValueOnce(
      new BDLAuthError(401, "/wnba/v1/games")
    );

    const tickPromise = (service as unknown as { tick(): Promise<void> }).tick();
    await expect(tickPromise).rejects.toBeInstanceOf(BDLAuthError);

    const status = service.getStatus();
    expect(status.lastRunErrorKind).toBe("auth");
    expect(status.lastRunError).toMatch(/401/);
  });

  // -------------------------------------------------------------------------
  // getStatus() — reflects internal state correctly
  // -------------------------------------------------------------------------

  it("getStatus() returns isRunning=false before start() is called", () => {
    expect(service.getStatus().isRunning).toBe(false);
  });

  it("getStatus() returns isRunning=true after start() is called", () => {
    setupDbSelectSequence([[]]);
    service.start();
    expect(service.getStatus().isRunning).toBe(true);
    service.stop();
  });

  it("getStatus() reflects trackedGameIds and trackedExternalIds after poll", async () => {
    // externalId deliberately does not match bdlGame.id so status logic is
    // bypassed; we only care that the tracked arrays are populated.
    const game = makeGame({ id: 7, externalId: "ext-7" });

    setupDbSelectSequence([[game]]);

    vi.mocked(fetchWnbaGames).mockResolvedValueOnce([
      { id: 999, status: "live", home_score: 0, away_score: 0 },
    ]);
    vi.mocked(fetchWnbaBoxScores).mockResolvedValueOnce([]);

    await (service as unknown as { poll(): Promise<void> }).poll();

    const status = service.getStatus();
    expect(status.trackedGameIds).toContain(7);
    expect(status.trackedExternalIds).toContain("ext-7");
  });

  it("getStatus() returns lastRunError=null when poll succeeds", async () => {
    setupDbSelectSequence([[]]);

    await (service as unknown as { tick(): Promise<void> }).tick();

    const status = service.getStatus();
    expect(status.lastRunError).toBeNull();
    expect(status.lastRunErrorKind).toBeNull();
  });
});
