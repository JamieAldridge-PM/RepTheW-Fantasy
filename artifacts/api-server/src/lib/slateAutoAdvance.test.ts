/**
 * Unit tests for slateAutoAdvance.ts
 *
 * Verifies that checkAndResolveCompletedSlates():
 * - returns [] immediately when no pending game sessions exist
 * - skips slates whose game list is empty
 * - skips slates where at least one game is not "final"
 * - calls runResolutionJob and marks sessions "final" when all games are final
 * - marks sessions "final" only for fully-resolved slates
 * - catches and logs resolution job errors without throwing
 *
 * All DB calls and the resolution job are mocked so no real DB connection
 * or network I/O is needed.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Mocks — must be declared before any imports that use them
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => {
  const gameSessionsTable = { slateId: "slateId", status: "status", id: "id" };
  const slatesTable = { id: "id", gameIds: "gameIds" };
  const gamesTable = { id: "id", status: "status" };

  const db = {
    select: vi.fn(),
    update: vi.fn(),
  };

  return { db, gameSessionsTable, slatesTable, gamesTable };
});

vi.mock("./slateResolutionJob", () => ({
  runResolutionJob: vi.fn(),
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
// Import after mocks
// ---------------------------------------------------------------------------

const { db } = await import("@workspace/db");
const { runResolutionJob } = await import("./slateResolutionJob");
const { checkAndResolveCompletedSlates } = await import("./slateAutoAdvance");

// ---------------------------------------------------------------------------
// Mock helpers
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

/**
 * Enqueue a sequence of row arrays to be returned by successive db.select()
 * chain calls. Each chain supports:
 *   await db.select().from(t).where(...)
 *   await db.select().from(t)              (no .where — thenable from())
 */
function setupSelectSequence(responses: Row[][]) {
  let callIndex = 0;
  vi.mocked(db.select).mockImplementation(() => {
    const rows = responses[callIndex] ?? [];
    callIndex++;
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
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("checkAndResolveCompletedSlates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(runResolutionJob).mockResolvedValue({
      entriesScored: 2,
      h2hResultsWritten: 1,
      leaguesRebuilt: 1,
    });
    setupUpdate();
  });

  it("returns [] immediately when no pending sessions exist", async () => {
    // db.select() for pending sessions → empty
    setupSelectSequence([[]]);

    const result = await checkAndResolveCompletedSlates();

    expect(result).toEqual([]);
    expect(runResolutionJob).not.toHaveBeenCalled();
  });

  it("skips a slate that has no games (empty gameIds)", async () => {
    // 1. pending sessions → slateId 1
    // 2. slates query   → slate with empty gameIds
    setupSelectSequence([
      [{ slateId: 1 }],
      [{ id: 1, gameIds: [] }],
    ]);

    const result = await checkAndResolveCompletedSlates();

    expect(result).toEqual([]);
    expect(runResolutionJob).not.toHaveBeenCalled();
  });

  it("skips a slate where at least one game is not yet final", async () => {
    // 1. pending sessions → slateId 2
    // 2. slates          → slate 2 with two games
    // 3. games           → one live, one final
    setupSelectSequence([
      [{ slateId: 2 }],
      [{ id: 2, gameIds: [10, 11] }],
      [
        { id: 10, status: "live" },
        { id: 11, status: "final" },
      ],
    ]);

    const result = await checkAndResolveCompletedSlates();

    expect(result).toEqual([]);
    expect(runResolutionJob).not.toHaveBeenCalled();
  });

  it("resolves a slate when all games are final", async () => {
    // 1. pending sessions → slateId 3
    // 2. slates          → slate 3 with two games
    // 3. games           → both final
    setupSelectSequence([
      [{ slateId: 3 }],
      [{ id: 3, gameIds: [20, 21] }],
      [
        { id: 20, status: "final" },
        { id: 21, status: "final" },
      ],
    ]);

    const result = await checkAndResolveCompletedSlates();

    expect(runResolutionJob).toHaveBeenCalledOnce();
    expect(runResolutionJob).toHaveBeenCalledWith(3);
    expect(db.update).toHaveBeenCalled();
    expect(result).toEqual([3]);
  });

  it("only resolves the fully-final slate when two slates are pending", async () => {
    // 1. pending sessions → slateIds 4 and 5
    // 2. slates          → slate 4 (two games) and slate 5 (one game)
    // 3. games for slate 4 → one live, one final  → skip
    // 4. games for slate 5 → all final            → resolve
    setupSelectSequence([
      [{ slateId: 4 }, { slateId: 5 }],
      [
        { id: 4, gameIds: [30, 31] },
        { id: 5, gameIds: [32] },
      ],
      [
        { id: 30, status: "live" },
        { id: 31, status: "final" },
      ],
      [{ id: 32, status: "final" }],
    ]);

    const result = await checkAndResolveCompletedSlates();

    expect(runResolutionJob).toHaveBeenCalledOnce();
    expect(runResolutionJob).toHaveBeenCalledWith(5);
    expect(result).toEqual([5]);
  });

  it("catches resolution job errors and returns [] without throwing", async () => {
    // 1. pending sessions → slateId 6
    // 2. slates          → slate 6 with one game
    // 3. games           → final
    setupSelectSequence([
      [{ slateId: 6 }],
      [{ id: 6, gameIds: [40] }],
      [{ id: 40, status: "final" }],
    ]);

    vi.mocked(runResolutionJob).mockRejectedValueOnce(new Error("DB error"));

    const result = await checkAndResolveCompletedSlates();

    expect(runResolutionJob).toHaveBeenCalledOnce();
    // Resolution failed — slate should NOT be in the returned list.
    expect(result).toEqual([]);
    // Sessions must NOT be marked final (update not called for a failed run).
    expect(db.update).not.toHaveBeenCalled();
  });

  it("does not call update when resolution job fails", async () => {
    setupSelectSequence([
      [{ slateId: 7 }],
      [{ id: 7, gameIds: [50] }],
      [{ id: 50, status: "final" }],
    ]);

    vi.mocked(runResolutionJob).mockRejectedValueOnce(new Error("timeout"));

    await checkAndResolveCompletedSlates();

    expect(db.update).not.toHaveBeenCalled();
  });

  it("marks sessions final after a successful resolution", async () => {
    setupSelectSequence([
      [{ slateId: 8 }],
      [{ id: 8, gameIds: [60] }],
      [{ id: 60, status: "final" }],
    ]);

    await checkAndResolveCompletedSlates();

    expect(db.update).toHaveBeenCalledOnce();
    const updateChain = vi.mocked(db.update).mock.results[0]!.value as {
      set: ReturnType<typeof vi.fn>;
      where: ReturnType<typeof vi.fn>;
    };
    expect(updateChain.set).toHaveBeenCalledWith({ status: "final" });
  });
});
