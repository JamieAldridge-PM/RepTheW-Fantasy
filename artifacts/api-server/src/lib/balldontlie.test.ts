/**
 * Unit tests for balldontlie.ts
 *
 * MOCKS USED IN THIS FILE:
 * - global `fetch`: replaced with `vi.fn()` via `vi.stubGlobal` so no real HTTP
 *   requests are made. Each test controls the returned Response object.
 * - `process.env.BALLDONTLIE_API_KEY`: stubbed with `vi.stubEnv` so tests are
 *   deterministic and do not require a real API key in CI.
 *
 * Pure functions (`mapBDLStatusToInternal`, `mapBDLStatsToInternal`) require NO
 * mocking — they have no side effects or external dependencies.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  mapBDLStatusToInternal,
  mapBDLStatsToInternal,
  fetchWnbaBoxScores,
  fetchWnbaGames,
  fetchWnbaGamesByDate,
  searchWnbaPlayerByName,
  fetchWnbaCareerAverages,
  BDLAuthError,
  BDLApiError,
  type BDLPlayerStats,
} from "./balldontlie";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mockResponse(status: number, body: unknown, statusText = "OK"): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

const FAKE_KEY = "test-api-key";

// ---------------------------------------------------------------------------
// Pure-function tests — no mocks needed
// ---------------------------------------------------------------------------

describe("mapBDLStatusToInternal", () => {
  it('maps "final" → "final"', () => {
    expect(mapBDLStatusToInternal("final")).toBe("final");
  });

  it('maps "Final" (mixed case) → "final"', () => {
    expect(mapBDLStatusToInternal("Final")).toBe("final");
  });

  it('maps "Final/OT" → "final"', () => {
    expect(mapBDLStatusToInternal("Final/OT")).toBe("final");
  });

  it('maps "final/2OT" → "final"', () => {
    expect(mapBDLStatusToInternal("final/2OT")).toBe("final");
  });

  it('maps "post" → "final"', () => {
    expect(mapBDLStatusToInternal("post")).toBe("final");
  });

  // BDL scheduled-game statuses are clock strings like "7:30 pm ET".
  // They contain ":" but must map to "scheduled", not "live".

  it('maps time string "7:30 pm et" → "scheduled" (not "live")', () => {
    expect(mapBDLStatusToInternal("7:30 pm et")).toBe("scheduled");
  });

  it('maps "7:00 pm ET" → "scheduled"', () => {
    expect(mapBDLStatusToInternal("7:00 pm ET")).toBe("scheduled");
  });

  it('maps "7:00 pm EDT" → "scheduled"', () => {
    expect(mapBDLStatusToInternal("7:00 pm EDT")).toBe("scheduled");
  });

  it('maps "7:00 pm EST" → "scheduled"', () => {
    expect(mapBDLStatusToInternal("7:00 pm EST")).toBe("scheduled");
  });

  it('maps "12:30 am ET" → "scheduled"', () => {
    expect(mapBDLStatusToInternal("12:30 am ET")).toBe("scheduled");
  });

  it('maps "in progress" → "live"', () => {
    expect(mapBDLStatusToInternal("in progress")).toBe("live");
  });

  it('maps "halftime" → "live"', () => {
    expect(mapBDLStatusToInternal("halftime")).toBe("live");
  });

  it('maps a live score string "Q3 5:32" → "live" (colon in non-clock context)', () => {
    expect(mapBDLStatusToInternal("Q3 5:32")).toBe("live");
  });

  it('maps unknown string "TBD" → "scheduled"', () => {
    expect(mapBDLStatusToInternal("TBD")).toBe("scheduled");
  });

  it('maps empty string → "scheduled"', () => {
    expect(mapBDLStatusToInternal("")).toBe("scheduled");
  });
});

describe("mapBDLStatsToInternal", () => {
  const fullStat: BDLPlayerStats = {
    id: 1,
    player: { id: 42, first_name: "Breanna", last_name: "Stewart" },
    game: { id: 10, date: "2024-06-01", season: 2024 },
    pts: 20,
    reb: 8,
    ast: 3,
    stl: 2,
    blk: 1,
    turnover: 2,
    oreb: 1,
    fga: 14,
    fta: 5,
  };

  it("maps all fields correctly for a full stat line", () => {
    const result = mapBDLStatsToInternal(fullStat);
    expect(result).toEqual({
      externalPlayerId: 42,
      playerName: "Breanna Stewart",
      pts: 20,
      reb: 8,
      ast: 3,
      stl: 2,
      blk: 1,
      tov: 2,
      oreb: 1,
      fga: 14,
      fta: 5,
    });
  });

  it("defaults null fields to 0", () => {
    const nullStat: BDLPlayerStats = {
      player: { id: 7, first_name: "Sabrina", last_name: "Ionescu" },
      game: { id: 11, date: "2024-06-02", season: 2024 },
      pts: null,
      reb: null,
      ast: null,
      stl: null,
      blk: null,
      turnover: null,
      oreb: null,
      fga: null,
      fta: null,
    };
    const result = mapBDLStatsToInternal(nullStat);
    expect(result.pts).toBe(0);
    expect(result.reb).toBe(0);
    expect(result.ast).toBe(0);
    expect(result.stl).toBe(0);
    expect(result.blk).toBe(0);
    expect(result.tov).toBe(0);
    expect(result.oreb).toBe(0);
    expect(result.fga).toBe(0);
    expect(result.fta).toBe(0);
  });

  it("constructs playerName from first_name + last_name", () => {
    const result = mapBDLStatsToInternal(fullStat);
    expect(result.playerName).toBe("Breanna Stewart");
  });
});

// ---------------------------------------------------------------------------
// Network-function tests — fetch and env are mocked
// ---------------------------------------------------------------------------

describe("fetchWnbaBoxScores", () => {
  beforeEach(() => {
    vi.stubEnv("BALLDONTLIE_API_KEY", FAKE_KEY);
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("returns stat lines on success", async () => {
    const fakeStat: BDLPlayerStats = {
      player: { id: 1, first_name: "A", last_name: "B" },
      game: { id: 10, date: "2024-06-01", season: 2024 },
      pts: 10, reb: 5, ast: 2, stl: 1, blk: 0, turnover: 1, oreb: 1, fga: 8, fta: 2,
    };
    vi.mocked(fetch).mockResolvedValueOnce(
      mockResponse(200, { data: [fakeStat] })
    );
    const result = await fetchWnbaBoxScores("123");
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ pts: 10 });
  });

  it("returns empty array when data is empty", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockResponse(200, { data: [] }));
    const result = await fetchWnbaBoxScores("123");
    expect(result).toEqual([]);
  });

  it("throws BDLAuthError on 401", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockResponse(401, {}, "Unauthorized"));
    const err = await fetchWnbaBoxScores("123").catch((e) => e);
    expect(err).toBeInstanceOf(BDLAuthError);
    expect(err.statusCode).toBe(401);
  });

  it("throws BDLAuthError on 403", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockResponse(403, {}, "Forbidden"));
    const err = await fetchWnbaBoxScores("123").catch((e) => e);
    expect(err).toBeInstanceOf(BDLAuthError);
    expect(err.statusCode).toBe(403);
  });

  it("throws BDLApiError on 500", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockResponse(500, {}, "Internal Server Error"));
    const err = await fetchWnbaBoxScores("123").catch((e) => e);
    expect(err).toBeInstanceOf(BDLApiError);
    expect(err.statusCode).toBe(500);
  });

  it("sends Authorization header when API key is set", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockResponse(200, { data: [] }));
    await fetchWnbaBoxScores("99");
    const [, options] = vi.mocked(fetch).mock.calls[0]!;
    expect((options as RequestInit).headers).toMatchObject({ Authorization: FAKE_KEY });
  });
});

describe("fetchWnbaGames", () => {
  beforeEach(() => {
    vi.stubEnv("BALLDONTLIE_API_KEY", FAKE_KEY);
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("returns empty array and makes no fetch call when gameIds is empty", async () => {
    const result = await fetchWnbaGames([]);
    expect(result).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns games on success with multiple IDs", async () => {
    const fakeGames = [
      { id: 1, status: "final", home_score: 80, away_score: 75 },
      { id: 2, status: "live", home_score: 40, away_score: 38 },
    ];
    vi.mocked(fetch).mockResolvedValueOnce(mockResponse(200, { data: fakeGames }));
    const result = await fetchWnbaGames(["1", "2"]);
    expect(result).toHaveLength(2);
    expect(result[0]!.id).toBe(1);
    expect(result[1]!.status).toBe("live");
  });

  it("throws BDLAuthError on 401", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockResponse(401, {}, "Unauthorized"));
    await expect(fetchWnbaGames(["1"])).rejects.toBeInstanceOf(BDLAuthError);
  });
});

describe("fetchWnbaGamesByDate", () => {
  beforeEach(() => {
    vi.stubEnv("BALLDONTLIE_API_KEY", FAKE_KEY);
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("returns games on success", async () => {
    const fakeGames = [{ id: 5, status: "final", home_score: 90, away_score: 85 }];
    vi.mocked(fetch).mockResolvedValueOnce(mockResponse(200, { data: fakeGames }));
    const result = await fetchWnbaGamesByDate("2024-06-15");
    expect(result).toHaveLength(1);
    expect(result[0]!.id).toBe(5);
  });

  it("returns empty array when no games on that date", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockResponse(200, { data: [] }));
    const result = await fetchWnbaGamesByDate("2024-01-01");
    expect(result).toEqual([]);
  });
});

describe("searchWnbaPlayerByName", () => {
  beforeEach(() => {
    vi.stubEnv("BALLDONTLIE_API_KEY", FAKE_KEY);
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("returns player id for exact name match", async () => {
    const players = [
      { id: 10, first_name: "Breanna", last_name: "Stewart", position: "F" },
      { id: 20, first_name: "Breanna", last_name: "Jones", position: "G" },
    ];
    vi.mocked(fetch).mockResolvedValueOnce(mockResponse(200, { data: players }));
    const result = await searchWnbaPlayerByName("Breanna Stewart");
    expect(result).toBe(10);
  });

  it("returns first result as fuzzy fallback when no exact match", async () => {
    const players = [
      { id: 30, first_name: "Sabrina", last_name: "Ionescu", position: "G" },
      { id: 31, first_name: "Sabrina", last_name: "Other", position: "F" },
    ];
    vi.mocked(fetch).mockResolvedValueOnce(mockResponse(200, { data: players }));
    const result = await searchWnbaPlayerByName("Sabrina");
    expect(result).toBe(30);
  });

  it("returns null when no players found", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(mockResponse(200, { data: [] }));
    const result = await searchWnbaPlayerByName("Unknown Player");
    expect(result).toBeNull();
  });
});

describe("fetchWnbaCareerAverages", () => {
  beforeEach(() => {
    vi.stubEnv("BALLDONTLIE_API_KEY", FAKE_KEY);
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("returns averages for multiple seasons sorted newest-first", async () => {
    const makeAvg = (season: number, pts: number) => ({
      player_id: 1,
      season,
      games_played: 30,
      pts,
      reb: 6,
      ast: 4,
      stl: 1,
      blk: 0,
      fg_pct: 0.45,
      fg3_pct: null,
      ft_pct: null,
      turnover: 2,
    });

    vi.mocked(fetch)
      .mockResolvedValueOnce(mockResponse(200, { data: [makeAvg(2022, 18)] }))
      .mockResolvedValueOnce(mockResponse(200, { data: [makeAvg(2023, 20)] }))
      .mockResolvedValueOnce(mockResponse(200, { data: [makeAvg(2024, 22)] }));

    const result = await fetchWnbaCareerAverages(1, [2022, 2023, 2024]);
    expect(result).toHaveLength(3);
    expect(result[0]!.season).toBe(2024);
    expect(result[1]!.season).toBe(2023);
    expect(result[2]!.season).toBe(2022);
    expect(result[0]!.pts).toBe(22);
  });

  it("silently skips a season that returns a non-ok response", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockResponse(200, { data: [{ player_id: 1, season: 2023, games_played: 25, pts: 15, reb: 5, ast: 3, stl: 1, blk: 0, fg_pct: 0.4, fg3_pct: null, ft_pct: null, turnover: 1 }] }))
      .mockResolvedValueOnce(mockResponse(404, {}));

    const result = await fetchWnbaCareerAverages(1, [2023, 2024]);
    expect(result).toHaveLength(1);
    expect(result[0]!.season).toBe(2023);
  });

  it("returns empty array when all seasons have no data", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(mockResponse(200, { data: [] }))
      .mockResolvedValueOnce(mockResponse(200, { data: [] }));

    const result = await fetchWnbaCareerAverages(1, [2022, 2023]);
    expect(result).toEqual([]);
  });
});
