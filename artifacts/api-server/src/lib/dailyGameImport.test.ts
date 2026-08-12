/**
 * Unit tests for dailyGameImport.ts
 *
 * MOCKS:
 * - `@workspace/db`: Drizzle db + table stubs (no real DB connection)
 * - `./balldontlie`: fetchWnbaGamesByDate stubbed (no real HTTP)
 * - `./logger`: no-op stubs
 *
 * Tests cover:
 * 1. Eastern-time date helpers (date boundary, offset)
 * 2. importGamesForDate() inserts new games and creates slates
 * 3. importGamesForDate() updates tipoff / teams / status on re-import
 * 4. importGamesForDate() is idempotent when nothing changes (skips update)
 * 5. Concurrent-import safety: ON CONFLICT path records the game id
 * 6. DailyGameImportService.run() detects and imports missed days
 * 7. DailyGameImportService.getStatus() exposes last-run summary
 *
 * NOTE on BDL time-string status:
 *   BDL represents scheduled games with time strings like "7:00 pm ET".
 *   Because these strings contain ":", mapBDLStatusToInternal() returns
 *   "live" for them. This is pre-existing behaviour that this task does
 *   not change. Tests use "final" or exact status strings that reflect
 *   what the code actually does.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Mock @workspace/db BEFORE any imports that use it
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => {
  const gamesTable = {
    id: "id",
    externalId: "externalId",
    status: "status",
    tipOffAt: "tipOffAt",
    homeTeam: "homeTeam",
    awayTeam: "awayTeam",
  };
  const slatesTable = {
    id: "id",
    gameDate: "gameDate",
    gameIds: "gameIds",
  };

  const db = {
    select: vi.fn(),
    update: vi.fn(),
    insert: vi.fn(),
  };

  return { db, gamesTable, slatesTable };
});

vi.mock("./balldontlie", async (importOriginal) => {
  const original = await importOriginal<typeof import("./balldontlie")>();
  return {
    ...original,
    fetchWnbaGamesByDate: vi.fn(),
  };
});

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

const { db } = await import("@workspace/db");
const { fetchWnbaGamesByDate, BDLAuthError } = await import("./balldontlie");
const {
  easternDateString,
  easternDateStringOffset,
  parseTipOffAt,
  importGamesForDate,
  DailyGameImportService,
} = await import("./dailyGameImport");

// ---------------------------------------------------------------------------
// DB mock helpers
// ---------------------------------------------------------------------------

/**
 * Make db.select() return rows in sequence.
 * Each chain is thenable (for `.from()` with no `.where()`) and exposes
 * `.where()` returning a resolved promise, matching both usage patterns.
 */
function setupSelectSequence(responses: unknown[][]) {
  let call = 0;
  vi.mocked(db.select).mockImplementation(() => {
    const rows = responses[call] ?? [];
    call++;
    const resolved = Promise.resolve(rows);
    const fromObj = {
      where: vi.fn().mockReturnValue(resolved),
      then: (res: (v: unknown) => void, rej: (e: unknown) => void) =>
        resolved.then(res, rej),
    };
    return { from: vi.fn().mockReturnValue(fromObj) } as never;
  });
}

function setupUpdate() {
  const chain = {
    set: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue([]),
  };
  vi.mocked(db.update).mockReturnValue(chain as never);
  return chain;
}

/** BDL game fixture — status "final" maps unambiguously to "final". */
function makeBDLGame(overrides: Record<string, unknown> = {}) {
  return {
    id: 100,
    status: "final",
    home_score: 80,
    away_score: 75,
    home_team: { id: 1, abbreviation: "LAS", full_name: "Las Vegas Aces" },
    visitor_team: { id: 2, abbreviation: "NY", full_name: "New York Liberty" },
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. Eastern-time date helpers
// ---------------------------------------------------------------------------

describe("easternDateString()", () => {
  // ---- Summer: EDT = UTC-4 ----

  it("(EDT) returns the ET date when UTC has crossed midnight but ET has not", () => {
    // 2026-06-16T02:00:00Z = 10 pm ET on June 15 (UTC-4)
    const utcMidnight = new Date("2026-06-16T02:00:00Z");
    expect(easternDateString(utcMidnight)).toBe("2026-06-15");
  });

  it("(EDT) returns the same date when UTC and ET are on the same calendar day", () => {
    // 2026-06-15T18:00:00Z = 2 pm ET
    const afternoon = new Date("2026-06-15T18:00:00Z");
    expect(easternDateString(afternoon)).toBe("2026-06-15");
  });

  it("(EDT) returns the next day when it is after midnight in both UTC and ET", () => {
    // 2026-06-16T06:00:00Z = 2 am ET
    const earlyMorning = new Date("2026-06-16T06:00:00Z");
    expect(easternDateString(earlyMorning)).toBe("2026-06-16");
  });

  // ---- Winter: EST = UTC-5 (a fixed -4 offset would be wrong here) ----

  it("(EST) returns the prior ET date when UTC is 4 am but ET is still 11 pm", () => {
    // 2026-01-16T04:00:00Z = 11 pm ET on Jan 15 (UTC-5, not UTC-4)
    // A fixed -4 offset would wrongly return "2026-01-16".
    const lateNightUTC = new Date("2026-01-16T04:00:00Z");
    expect(easternDateString(lateNightUTC)).toBe("2026-01-15");
  });

  it("(EST) returns the correct ET date in the morning", () => {
    // 2026-01-15T14:00:00Z = 9 am ET on Jan 15
    const morningUTC = new Date("2026-01-15T14:00:00Z");
    expect(easternDateString(morningUTC)).toBe("2026-01-15");
  });
});

describe("easternDateStringOffset()", () => {
  it("returns tomorrow's ET date when daysAhead=1", () => {
    const now = new Date("2026-06-15T18:00:00Z");
    expect(easternDateStringOffset(1, now)).toBe("2026-06-16");
  });

  it("returns yesterday's ET date when daysAhead=-1", () => {
    const now = new Date("2026-06-15T18:00:00Z");
    expect(easternDateStringOffset(-1, now)).toBe("2026-06-14");
  });

  // ---- DST spring-forward boundary (2026-03-08 in ET) ----
  // At 2026-03-09T04:00:00Z = midnight ET (EDT, UTC-4) — the first moment
  // after spring-forward clocks advanced an hour.
  // Subtracting 24 UTC hours lands at 2026-03-08T04:00:00Z = 11 pm ET on
  // March 7 (still EST, UTC-5), which would return "2026-03-07" — wrong.
  // Calendar-day arithmetic must return the correct "2026-03-08".

  it("(spring-forward) returns March 8 when going back 1 day from midnight ET on March 9", () => {
    // 2026-03-09 04:00 UTC = midnight ET (EDT; clocks sprang forward at 2am on March 8)
    const now = new Date("2026-03-09T04:00:00Z");
    expect(easternDateStringOffset(-1, now)).toBe("2026-03-08");
  });

  it("(spring-forward) returns March 10 when going forward 1 day from midnight ET on March 9", () => {
    const now = new Date("2026-03-09T04:00:00Z");
    expect(easternDateStringOffset(1, now)).toBe("2026-03-10");
  });

  // ---- DST fall-back boundary (2026-11-01 in ET) ----
  it("(fall-back) returns October 31 when going back 1 day from midnight ET on November 1", () => {
    // 2026-11-01T05:00:00Z = midnight EST (UTC-5; clocks fell back at 2am on Nov 1)
    const now = new Date("2026-11-01T05:00:00Z");
    expect(easternDateStringOffset(-1, now)).toBe("2026-10-31");
  });
});

// ---------------------------------------------------------------------------
// 1b. parseTipOffAt() — DST-aware UTC conversion
// ---------------------------------------------------------------------------

describe("parseTipOffAt()", () => {
  it('returns null for non-time statuses like "final"', () => {
    expect(parseTipOffAt("2026-06-15", "final")).toBeNull();
    expect(parseTipOffAt("2026-06-15", "post")).toBeNull();
    expect(parseTipOffAt("2026-06-15", "")).toBeNull();
  });

  it('(explicit EDT) maps "7:00 pm EDT" to 23:00 UTC regardless of date', () => {
    // EDT = UTC-4: 7pm + 4h = 23:00 UTC
    const result = parseTipOffAt("2026-06-15", "7:00 pm EDT");
    expect(result).toEqual(new Date("2026-06-15T23:00:00Z"));
  });

  it('(explicit EST) maps "7:00 pm EST" to midnight UTC (next day)', () => {
    // EST = UTC-5: 7pm + 5h = 24:00 → 2026-01-15T00:00:00Z the next day
    const result = parseTipOffAt("2026-01-15", "7:00 pm EST");
    expect(result).toEqual(new Date("2026-01-16T00:00:00Z"));
  });

  it('(ET on summer date) infers EDT and maps "7:00 pm ET" to 23:00 UTC', () => {
    // June is EDT (UTC-4)
    const result = parseTipOffAt("2026-06-15", "7:00 pm ET");
    expect(result).toEqual(new Date("2026-06-15T23:00:00Z"));
  });

  it('(ET on winter date) infers EST and maps "7:00 pm ET" to midnight UTC', () => {
    // January is EST (UTC-5): 7pm + 5h = 24:00 → next-day midnight
    const result = parseTipOffAt("2026-01-15", "7:00 pm ET");
    expect(result).toEqual(new Date("2026-01-16T00:00:00Z"));
  });

  it("correctly converts an am tip-off with explicit EDT", () => {
    // "12:00 am EDT" = midnight ET = 04:00 UTC
    const result = parseTipOffAt("2026-06-16", "12:00 am EDT");
    expect(result).toEqual(new Date("2026-06-16T04:00:00Z"));
  });
});

// ---------------------------------------------------------------------------
// 2. importGamesForDate() — new game inserted, slate created
// ---------------------------------------------------------------------------

describe("importGamesForDate()", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupUpdate();
  });

  it("inserts a new game and creates a slate when the game does not yet exist", async () => {
    vi.mocked(fetchWnbaGamesByDate).mockResolvedValueOnce([makeBDLGame()]);

    // Only the game externalId lookup; no separate slate lookup (atomic upsert)
    setupSelectSequence([[]]);

    // insertCall 1 = game (onConflictDoNothing); insertCall 2 = slate (onConflictDoUpdate)
    let insertCall = 0;
    vi.mocked(db.insert).mockImplementation(() => {
      insertCall++;
      if (insertCall === 1) {
        return {
          values: vi.fn().mockReturnThis(),
          onConflictDoNothing: vi.fn().mockReturnThis(),
          returning: vi.fn().mockResolvedValue([{ id: 42 }]),
        } as never;
      }
      return {
        values: vi.fn().mockReturnThis(),
        onConflictDoUpdate: vi.fn().mockReturnThis(),
        returning: vi.fn().mockResolvedValue([{ id: 7 }]),
      } as never;
    });

    const result = await importGamesForDate("2026-06-15");

    expect(result.imported).toBe(1);
    expect(result.updated).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.slateId).toBe(7);
    expect(result.gameIds).toContain(42);
  });

  it("stores a BDL clock-string game as 'scheduled' (not 'live') with its parsed tipoff time", async () => {
    // BDL represents tomorrow's game as "7:00 pm ET" — a clock string.
    // mapBDLStatusToInternal must classify this as "scheduled", not "live".
    vi.mocked(fetchWnbaGamesByDate).mockResolvedValueOnce([
      makeBDLGame({ status: "7:00 pm ET" }),
    ]);

    // Only the game externalId lookup; no separate slate lookup (atomic upsert)
    setupSelectSequence([[]]);

    let insertCall = 0;
    vi.mocked(db.insert).mockImplementation(() => {
      insertCall++;
      if (insertCall === 1) {
        return {
          values: vi.fn().mockReturnThis(),
          onConflictDoNothing: vi.fn().mockReturnThis(),
          returning: vi.fn().mockResolvedValue([{ id: 55 }]),
        } as never;
      }
      return {
        values: vi.fn().mockReturnThis(),
        onConflictDoUpdate: vi.fn().mockReturnThis(),
        returning: vi.fn().mockResolvedValue([{ id: 66 }]),
      } as never;
    });

    const result = await importGamesForDate("2026-06-16");

    expect(result.imported).toBe(1);
    // Inspect the status value set on the game insert via the mock's values() call
    const insertedValues = vi.mocked(db.insert).mock.results[0]?.value as {
      values: ReturnType<typeof vi.fn>;
    };
    expect(
      (insertedValues?.values as ReturnType<typeof vi.fn>)?.mock?.calls?.[0]?.[0]?.status
    ).toBe("scheduled");
    expect(result.slateId).toBe(66);
  });

  it("creates an empty slate atomically for a no-game date so catch-up does not re-fetch it", async () => {
    vi.mocked(fetchWnbaGamesByDate).mockResolvedValueOnce([]);

    // No reads at all — the atomic onConflictDoUpdate handles both insert & conflict
    vi.mocked(db.insert).mockImplementation(() => ({
      values: vi.fn().mockReturnThis(),
      onConflictDoUpdate: vi.fn().mockReturnThis(),
      returning: vi.fn().mockResolvedValue([{ id: 7 }]),
    } as never));

    const result = await importGamesForDate("2026-06-20");

    expect(result.imported).toBe(0);
    expect(result.updated).toBe(0);
    expect(result.gameIds).toHaveLength(0);
    // Slate ID returned from the upsert (whether new or pre-existing)
    expect(result.slateId).toBe(7);
    expect(db.insert).toHaveBeenCalledTimes(1);
    // onConflictDoUpdate was called on the slate insert (not onConflictDoNothing)
    const slateInsertChain = vi.mocked(db.insert).mock.results[0]?.value as {
      onConflictDoUpdate: ReturnType<typeof vi.fn>;
    };
    expect(slateInsertChain?.onConflictDoUpdate).toHaveBeenCalledOnce();
  });

  // -------------------------------------------------------------------------
  // 3a. Re-import updates status/teams when BDL returns a non-time status
  //     but PRESERVES the stored tipOffAt (no overwrite with fallback).
  // -------------------------------------------------------------------------

  it("updates status but preserves existing tipOffAt when BDL returns 'final'", async () => {
    // The game tipped off at 3 pm ET (stored), but BDL now shows "final".
    // tipOffAt must NOT be overwritten with the 23:00 UTC fallback.
    const storedTipOff = new Date("2026-06-15T19:00:00Z"); // 3 pm EDT

    vi.mocked(fetchWnbaGamesByDate).mockResolvedValueOnce([
      makeBDLGame({ status: "final" }),
    ]);

    // Only the game lookup; slate write is atomic (no select needed)
    setupSelectSequence([
      [{ id: 5, status: "scheduled", tipOffAt: storedTipOff, homeTeam: "LAS", awayTeam: "NY" }],
    ]);

    const updateChain = setupUpdate();

    vi.mocked(db.insert).mockImplementation(() => ({
      values: vi.fn().mockReturnThis(),
      onConflictDoUpdate: vi.fn().mockReturnThis(),
      returning: vi.fn().mockResolvedValue([{ id: 9 }]),
    } as never));

    const result = await importGamesForDate("2026-06-15");

    expect(result.updated).toBe(1);
    const setArg = vi.mocked(updateChain.set).mock.calls[0]?.[0];
    // status updated to "final"
    expect(setArg).toMatchObject({ status: "final" });
    // tipOffAt must NOT be in the update payload
    expect(setArg).not.toHaveProperty("tipOffAt");
  });

  // -------------------------------------------------------------------------
  // 3b. Re-import updates tipOffAt when BDL carries a parseable time string.
  // -------------------------------------------------------------------------

  it("updates tipOffAt when BDL carries a parseable time string and the time changed", async () => {
    // Stored: 7 pm ET. BDL now says "8:00 pm ET".
    const oldTipOff = new Date("2026-06-15T23:00:00Z"); // 7 pm EDT
    const newTipOff = new Date("2026-06-16T00:00:00Z"); // 8 pm EDT

    vi.mocked(fetchWnbaGamesByDate).mockResolvedValueOnce([
      makeBDLGame({ status: "8:00 pm ET" }),
    ]);

    // Only the game lookup; slate write is atomic
    setupSelectSequence([
      [{ id: 5, status: "scheduled", tipOffAt: oldTipOff, homeTeam: "LAS", awayTeam: "NY" }],
    ]);

    const updateChain = setupUpdate();

    vi.mocked(db.insert).mockImplementation(() => ({
      values: vi.fn().mockReturnThis(),
      onConflictDoUpdate: vi.fn().mockReturnThis(),
      returning: vi.fn().mockResolvedValue([{ id: 9 }]),
    } as never));

    const result = await importGamesForDate("2026-06-15");

    expect(result.updated).toBe(1);
    const setArg = vi.mocked(updateChain.set).mock.calls[0]?.[0];
    expect(setArg).toHaveProperty("tipOffAt", newTipOff);
  });

  // -------------------------------------------------------------------------
  // 4. Idempotent: no update when nothing has changed
  // -------------------------------------------------------------------------

  it("skips the update when an existing game's fields exactly match BDL", async () => {
    // BDL "final" → status "final", tipOffAt not parseable → no tipOff change check
    const tipOff = new Date("2026-06-15T19:00:00Z"); // some stored tip-off

    vi.mocked(fetchWnbaGamesByDate).mockResolvedValueOnce([
      makeBDLGame({ status: "final" }),
    ]);

    // Only the game lookup; slate write is atomic
    setupSelectSequence([
      [{ id: 5, status: "final", tipOffAt: tipOff, homeTeam: "LAS", awayTeam: "NY" }],
    ]);

    vi.mocked(db.insert).mockImplementation(() => ({
      values: vi.fn().mockReturnThis(),
      onConflictDoUpdate: vi.fn().mockReturnThis(),
      returning: vi.fn().mockResolvedValue([{ id: 9 }]),
    } as never));

    const result = await importGamesForDate("2026-06-15");

    expect(result.updated).toBe(0);
    expect(result.skipped).toBe(1);
    // The game row must NOT have been updated (confirmed by result.updated = 0)
    expect(db.update).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // 5. ON CONFLICT (concurrent import) path
  // -------------------------------------------------------------------------

  it("records the existing game id when insert returns no rows (ON CONFLICT)", async () => {
    vi.mocked(fetchWnbaGamesByDate).mockResolvedValueOnce([makeBDLGame({ id: 200 })]);

    // 1. externalId lookup → no existing game (triggers insert path)
    // 2. conflict recovery select → existing row id 77
    // No slate lookup (atomic upsert)
    setupSelectSequence([[], [{ id: 77 }]]);

    let insertCall = 0;
    vi.mocked(db.insert).mockImplementation(() => {
      insertCall++;
      if (insertCall === 1) {
        return {
          values: vi.fn().mockReturnThis(),
          onConflictDoNothing: vi.fn().mockReturnThis(),
          returning: vi.fn().mockResolvedValue([]), // conflict → empty
        } as never;
      }
      // Slate upsert
      return {
        values: vi.fn().mockReturnThis(),
        onConflictDoUpdate: vi.fn().mockReturnThis(),
        returning: vi.fn().mockResolvedValue([{ id: 88 }]),
      } as never;
    });

    const result = await importGamesForDate("2026-06-15");

    expect(result.imported).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.gameIds).toContain(77);
  });
});

// ---------------------------------------------------------------------------
// 6 & 7. DailyGameImportService — missed-day catch-up + observability
// ---------------------------------------------------------------------------

describe("DailyGameImportService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("getStatus() returns isRunning=false and no summary before start()", () => {
    const svc = new DailyGameImportService();
    expect(svc.getStatus().isRunning).toBe(false);
    expect(svc.getStatus().lastRunSummary).toBeNull();
  });

  // -------------------------------------------------------------------------
  // 6. Catch-up: missing dates are detected and imported
  // -------------------------------------------------------------------------

  it("run() detects and imports a missed date when its slate is absent", async () => {
    // 2 pm ET June 15 — today=June15, tomorrow=June16, candidates=June12–14
    const now = new Date("2026-06-15T18:00:00Z");

    // Select sequence (slate reads are now gone — only game lookups remain):
    // [0] findMissingDates → June12 missing, June13+14 exist
    // [1] June12: externalId lookup → none (triggers insert)
    // No more slate selects — the upsert is atomic
    setupSelectSequence([
      [{ gameDate: "2026-06-13" }, { gameDate: "2026-06-14" }],
      [],
    ]);

    // BDL: one game on catch-up date, none on today/tomorrow
    vi.mocked(fetchWnbaGamesByDate)
      .mockResolvedValueOnce([makeBDLGame()])   // June 12 catch-up
      .mockResolvedValueOnce([])                // June 15 today
      .mockResolvedValueOnce([]);               // June 16 tomorrow

    // insertCall 1: game insert (onConflictDoNothing)
    // insertCall 2: June12 slate upsert (onConflictDoUpdate)
    // insertCall 3: June15 empty-slate upsert (onConflictDoUpdate)
    // insertCall 4: June16 empty-slate upsert (onConflictDoUpdate)
    let insertCall = 0;
    vi.mocked(db.insert).mockImplementation(() => {
      insertCall++;
      if (insertCall === 1) {
        return {
          values: vi.fn().mockReturnThis(),
          onConflictDoNothing: vi.fn().mockReturnThis(),
          returning: vi.fn().mockResolvedValue([{ id: 999 }]),
        } as never;
      }
      return {
        values: vi.fn().mockReturnThis(),
        onConflictDoUpdate: vi.fn().mockReturnThis(),
        returning: vi.fn().mockResolvedValue([{ id: 1000 + insertCall }]),
      } as never;
    });

    setupUpdate();

    const svc = new DailyGameImportService();
    await (svc as unknown as { run(now: Date): Promise<void> }).run(now);

    const status = svc.getStatus();
    expect(status.lastRunSummary).not.toBeNull();
    expect(status.lastRunSummary!.catchupDates).toEqual(["2026-06-12"]);
    expect(status.lastRunSummary!.success).toBe(true);

    const importedDates = status.lastRunSummary!.dateResults.map((r) => r.date);
    expect(importedDates).toContain("2026-06-12");
    expect(importedDates).toContain("2026-06-15");
    expect(importedDates).toContain("2026-06-16");

    // The catch-up date had one game imported
    const catchupResult = status.lastRunSummary!.dateResults.find(
      (r) => r.date === "2026-06-12"
    );
    expect(catchupResult?.imported).toBe(1);
  });

  // -------------------------------------------------------------------------
  // 7. Observability: per-date results and error exposed in getStatus()
  // -------------------------------------------------------------------------

  it("run() exposes error and per-date results when one date fails", async () => {
    const now = new Date("2026-06-15T18:00:00Z");

    // findMissingDates → no missing dates (all 3 past days present)
    setupSelectSequence([
      [{ gameDate: "2026-06-12" }, { gameDate: "2026-06-13" }, { gameDate: "2026-06-14" }],
    ]);

    // Today throws; tomorrow succeeds with no games
    vi.mocked(fetchWnbaGamesByDate)
      .mockRejectedValueOnce(new Error("BDL network error"))
      .mockResolvedValueOnce([]);

    const svc = new DailyGameImportService();
    await (svc as unknown as { run(now: Date): Promise<void> }).run(now);

    const status = svc.getStatus();
    expect(status.lastRunError).toMatch(/BDL network error/);
    expect(status.lastRunSummary!.success).toBe(false);
    expect(status.lastRunSummary!.error).toMatch(/BDL network error/);

    // Tomorrow still ran (non-auth error, loop continues)
    const importedDates = status.lastRunSummary!.dateResults.map((r) => r.date);
    expect(importedDates).toContain("2026-06-16");
  });

  it("run() aborts remaining dates immediately on BDLAuthError", async () => {
    const now = new Date("2026-06-15T18:00:00Z");

    // findMissingDates → June 12 is missing (June 13+14 exist)
    setupSelectSequence([
      [{ gameDate: "2026-06-13" }, { gameDate: "2026-06-14" }],
    ]);

    vi.mocked(fetchWnbaGamesByDate).mockRejectedValue(
      new BDLAuthError(403, "/wnba/v1/games")
    );

    const svc = new DailyGameImportService();
    await (svc as unknown as { run(now: Date): Promise<void> }).run(now);

    const status = svc.getStatus();
    expect(status.lastRunError).toMatch(/plan/i);
    // Only the first date (catch-up) was attempted before the abort
    expect(fetchWnbaGamesByDate).toHaveBeenCalledTimes(1);
  });
});
