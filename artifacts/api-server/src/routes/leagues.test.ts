/**
 * Integration tests for league creation and member management routes.
 *
 * MOCKS USED:
 * - `@workspace/db`: Drizzle `db` and all table exports are replaced with
 *   chainable stubs so no real DB connection is needed.
 * - `../lib/roundRobinScheduler`: `generateAndStoreSchedule` and
 *   `handleMemberLeave` are replaced with no-op vi.fn() stubs.
 * - `../lib/logger`: Replaced with silent stubs so test output stays clean.
 *
 * Auth is exercised via real JWTs signed with a fixed JWT_SECRET set in
 * process.env before any module imports.
 *
 * Routes tested:
 *   POST   /api/leagues
 *   POST   /api/leagues/join/:inviteCode
 *   DELETE /api/leagues/:leagueId/members/:userId
 */

// ---------------------------------------------------------------------------
// Set JWT_SECRET before any module that imports auth.ts is loaded
// ---------------------------------------------------------------------------
process.env.JWT_SECRET = "test-secret-for-leagues";

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Mock @workspace/db BEFORE importing the app
// ---------------------------------------------------------------------------
vi.mock("@workspace/db", () => {
  const leaguesTable = { id: "id", name: "name", inviteCode: "inviteCode", createdBy: "createdBy" };
  const leagueMembersTable = {
    id: "id",
    leagueId: "leagueId",
    userId: "userId",
    status: "status",
  };
  const usersTable = { id: "id", username: "username" };
  const lineupsTable = { id: "id", slateId: "slateId", userId: "userId", totalScore: "totalScore" };
  const slatesTable = { id: "id", gameDate: "gameDate", gameIds: "gameIds" };
  const lineupPicksTable = {
    lineupId: "lineupId",
    playerId: "playerId",
    positionSlot: "positionSlot",
    fantasyScore: "fantasyScore",
    gameId: "gameId",
  };
  const playersTable = { id: "id", name: "name", team: "team" };
  const gamesTable = { id: "id", status: "status", tipOffAt: "tipOffAt" };
  const leagueMatchupSchedulesTable = {
    id: "id",
    leagueId: "leagueId",
    roundNumber: "roundNumber",
    userAId: "userAId",
    userBId: "userBId",
    byeUserId: "byeUserId",
    isPlayed: "isPlayed",
    slateId: "slateId",
  };
  const leagueStandingsTable = { leagueId: "leagueId", userId: "userId" };
  const h2hResultsTable = {
    sessionId: "sessionId",
    winnerUserId: "winnerUserId",
    loserUserId: "loserUserId",
    winnerScore: "winnerScore",
    loserScore: "loserScore",
    isForfeit: "isForfeit",
  };
  const gameSessionsTable = { id: "id", slateId: "slateId", leagueId: "leagueId" };

  const db = {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };

  return {
    db,
    leaguesTable,
    leagueMembersTable,
    usersTable,
    lineupsTable,
    slatesTable,
    lineupPicksTable,
    playersTable,
    gamesTable,
    leagueMatchupSchedulesTable,
    leagueStandingsTable,
    h2hResultsTable,
    gameSessionsTable,
  };
});

vi.mock("../lib/roundRobinScheduler", () => ({
  generateAndStoreSchedule: vi.fn().mockResolvedValue(undefined),
  handleMemberLeave: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../lib/logger", () => {
  const noop = vi.fn();
  const logger = {
    info: noop,
    debug: noop,
    warn: noop,
    error: noop,
    trace: noop,
    fatal: noop,
    silent: noop,
    child: vi.fn(),
    bindings: vi.fn().mockReturnValue({}),
    level: "info",
    levels: {
      values: { trace: 10, debug: 20, info: 30, warn: 40, error: 50, fatal: 60, silent: Infinity },
      labels: { 10: "trace", 20: "debug", 30: "info", 40: "warn", 50: "error", 60: "fatal" },
    },
    isLevelEnabled: vi.fn().mockReturnValue(false),
  };
  (logger.child as ReturnType<typeof vi.fn>).mockReturnValue(logger);
  return { logger };
});

// ---------------------------------------------------------------------------
// Imports AFTER mocks
// ---------------------------------------------------------------------------
import request from "supertest";
import { db } from "@workspace/db";
import { generateAndStoreSchedule, handleMemberLeave } from "../lib/roundRobinScheduler";
import { signToken } from "../lib/auth";
import app from "../app";

// ---------------------------------------------------------------------------
// DB mock helpers
// ---------------------------------------------------------------------------

/**
 * Sets up `db.select()` to return responses in order, each supporting
 * `.from().where()` or `.from()` (thenable).
 */
function setupDbSelectSequence(responses: unknown[][]) {
  let call = 0;
  vi.mocked(db.select).mockImplementation(() => {
    const rows = responses[call] ?? [];
    call++;
    const resolved = Promise.resolve(rows);
    const fromObj = {
      where: vi.fn().mockReturnValue(resolved),
      innerJoin: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnValue(resolved),
      then: (
        resolve: (v: unknown) => void,
        reject: (e: unknown) => void
      ) => resolved.then(resolve, reject),
    };
    return { from: vi.fn().mockReturnValue(fromObj) } as never;
  });
}

/** Sets up db.insert() to resolve with the given rows. */
function setupDbInsert(returning: unknown[] = []) {
  const chain = {
    values: vi.fn().mockReturnThis(),
    returning: vi.fn().mockResolvedValue(returning),
    then: (resolve: (v: unknown) => void) => Promise.resolve(returning).then(resolve),
  };
  vi.mocked(db.insert).mockReturnValue(chain as never);
}

/** Sets up db.delete() to resolve silently. */
function setupDbDelete() {
  const chain = {
    where: vi.fn().mockResolvedValue([]),
  };
  vi.mocked(db.delete).mockReturnValue(chain as never);
}

/** Sets up db.update() to resolve silently. */
function setupDbUpdate() {
  const chain = {
    set: vi.fn().mockReturnThis(),
    where: vi.fn().mockResolvedValue([]),
  };
  vi.mocked(db.update).mockReturnValue(chain as never);
}

// ---------------------------------------------------------------------------
// Token helpers
// ---------------------------------------------------------------------------

function bearerToken(userId: number, username = "testuser") {
  return `Bearer ${signToken({ userId, username })}`;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("POST /api/leagues", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when no auth token is provided", async () => {
    const res = await request(app).post("/api/leagues").send({ name: "My League" });
    expect(res.status).toBe(401);
  });

  it("returns 400 when name is missing", async () => {
    const res = await request(app)
      .post("/api/leagues")
      .set("Authorization", bearerToken(1))
      .send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/name/i);
  });

  it("creates a league and returns 201 with the new league", async () => {
    const newLeague = { id: 10, name: "Test League", inviteCode: "wn-ab12", createdBy: 1 };

    // 1st select: check for invite code collision → no existing league
    setupDbSelectSequence([[]]);
    setupDbInsert([newLeague]);

    // The insert for leagueMembersTable (no .returning()) must also succeed
    const insertChain = {
      values: vi.fn().mockReturnThis(),
      returning: vi.fn().mockResolvedValue([newLeague]),
      then: (resolve: (v: unknown) => void) => Promise.resolve([newLeague]).then(resolve),
    };
    vi.mocked(db.insert)
      .mockReturnValueOnce({ values: vi.fn().mockReturnValue(insertChain) } as never)
      .mockReturnValue({ values: vi.fn().mockResolvedValue([]) } as never);

    const res = await request(app)
      .post("/api/leagues")
      .set("Authorization", bearerToken(1))
      .send({ name: "Test League" });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: "Test League", memberCount: 1 });
    expect(generateAndStoreSchedule).toHaveBeenCalledWith(newLeague.id, [1]);
  });
});

// ---------------------------------------------------------------------------

describe("POST /api/leagues/join/:inviteCode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when no auth token is provided", async () => {
    const res = await request(app).post("/api/leagues/join/wn-ab12");
    expect(res.status).toBe(401);
  });

  it("returns 404 when the invite code does not match any league", async () => {
    // Leagues select returns nothing
    setupDbSelectSequence([[]]);

    const res = await request(app)
      .post("/api/leagues/join/wn-xxxx")
      .set("Authorization", bearerToken(2));

    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/not found/i);
  });

  it("returns existing membership info when user is already a member", async () => {
    const league = { id: 10, name: "Test League", inviteCode: "wn-ab12", createdBy: 1 };
    const existingMember = { leagueId: 10, userId: 2, status: "active" };
    const activeMembers = [existingMember];

    // 1: leagues lookup, 2: existing membership check, 3: active member count
    setupDbSelectSequence([[league], [existingMember], activeMembers]);

    const res = await request(app)
      .post("/api/leagues/join/wn-ab12")
      .set("Authorization", bearerToken(2));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: 10, status: "active" });
  });

  it("inserts a pending membership and returns 200 for a new join", async () => {
    const league = { id: 10, name: "Test League", inviteCode: "wn-ab12", createdBy: 1 };
    // 1: leagues lookup, 2: existing membership → none, 3: active members after insert
    setupDbSelectSequence([[league], [], [{ leagueId: 10, userId: 1, status: "active" }]]);
    setupDbInsert([]);

    const res = await request(app)
      .post("/api/leagues/join/wn-ab12")
      .set("Authorization", bearerToken(2));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: 10, status: "pending" });
    expect(db.insert).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------

describe("DELETE /api/leagues/:leagueId/members/:userId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when no auth token is provided", async () => {
    const res = await request(app).delete("/api/leagues/10/members/5");
    expect(res.status).toBe(401);
  });

  it("returns 404 when the league does not exist", async () => {
    // 1: leagues select → empty
    setupDbSelectSequence([[]]);

    const res = await request(app)
      .delete("/api/leagues/999/members/5")
      .set("Authorization", bearerToken(1));

    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/not found/i);
  });

  it("returns 403 when a non-creator tries to remove another member", async () => {
    const league = { id: 10, name: "Test League", inviteCode: "wn-ab12", createdBy: 1 };
    // Requester is user 3 (not owner, not the target user 5)
    setupDbSelectSequence([[league]]);

    const res = await request(app)
      .delete("/api/leagues/10/members/5")
      .set("Authorization", bearerToken(3));

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/authoris/i);
  });

  it("returns 403 when the league creator tries to remove themselves", async () => {
    const league = { id: 10, name: "Test League", inviteCode: "wn-ab12", createdBy: 1 };
    // Requester is user 1 (the creator), target is also 1 → self-removal blocked
    setupDbSelectSequence([[league]]);

    const res = await request(app)
      .delete("/api/leagues/10/members/1")
      .set("Authorization", bearerToken(1));

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/creator cannot remove/i);
  });

  it("returns 404 when the target user is not a member of the league", async () => {
    const league = { id: 10, name: "Test League", inviteCode: "wn-ab12", createdBy: 1 };
    // Members list does not include userId 5
    setupDbSelectSequence([[league], []]);

    const res = await request(app)
      .delete("/api/leagues/10/members/5")
      .set("Authorization", bearerToken(1));

    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/not a member/i);
  });

  it("allows the creator to remove another active member and regenerates the schedule", async () => {
    const league = { id: 10, name: "Test League", inviteCode: "wn-ab12", createdBy: 1 };
    const members = [
      { userId: 1, status: "active" },
      { userId: 5, status: "active" },
    ];
    // 1: leagues select, 2: members before delete
    setupDbSelectSequence([[league], members]);
    setupDbDelete();

    const res = await request(app)
      .delete("/api/leagues/10/members/5")
      .set("Authorization", bearerToken(1));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ leagueId: 10, userId: 5, remainingMembers: 1 });
    expect(handleMemberLeave).toHaveBeenCalledWith(10, 5, [1]);
  });

  it("allows a member to remove themselves (self-removal) and regenerates the schedule", async () => {
    const league = { id: 10, name: "Test League", inviteCode: "wn-ab12", createdBy: 1 };
    const members = [
      { userId: 1, status: "active" },
      { userId: 2, status: "active" },
    ];
    // Requester is user 2, removing themselves
    setupDbSelectSequence([[league], members]);
    setupDbDelete();

    const res = await request(app)
      .delete("/api/leagues/10/members/2")
      .set("Authorization", bearerToken(2));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ leagueId: 10, userId: 2, remainingMembers: 1 });
    expect(handleMemberLeave).toHaveBeenCalledWith(10, 2, [1]);
  });

  it("skips schedule regeneration when the removed member was pending (not active)", async () => {
    const league = { id: 10, name: "Test League", inviteCode: "wn-ab12", createdBy: 1 };
    const members = [
      { userId: 1, status: "active" },
      { userId: 5, status: "pending" },
    ];
    setupDbSelectSequence([[league], members]);
    setupDbDelete();

    const res = await request(app)
      .delete("/api/leagues/10/members/5")
      .set("Authorization", bearerToken(1));

    expect(res.status).toBe(200);
    // handleMemberLeave must NOT be called for a pending member removal
    expect(handleMemberLeave).not.toHaveBeenCalled();
  });

  it("returns 400 for non-numeric leagueId", async () => {
    const res = await request(app)
      .delete("/api/leagues/abc/members/5")
      .set("Authorization", bearerToken(1));
    expect(res.status).toBe(400);
  });
});
