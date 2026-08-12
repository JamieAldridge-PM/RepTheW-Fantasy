const WNBA_BASE_URL = "https://api.balldontlie.io/wnba/v1";

export interface BDLPlayer {
  id: number;
  first_name: string;
  last_name: string;
}

export interface BDLPlayerStats {
  id?: number;
  player: BDLPlayer;
  team?: { id: number; abbreviation: string; full_name: string };
  game: { id: number; date: string; season: number };
  pts: number | null;
  reb: number | null;
  ast: number | null;
  stl: number | null;
  blk: number | null;
  turnover: number | null;
  oreb: number | null;
  fga: number | null;
  fta: number | null;
}

export interface BDLBoxScoreResponse {
  data: BDLPlayerStats[];
  meta?: { next_cursor?: number; per_page?: number };
}

export interface BDLGame {
  id: number;
  status: string;
  home_score: number;
  away_score: number;
  home_team?: { id: number; abbreviation: string; full_name: string };
  visitor_team?: { id: number; abbreviation: string; full_name: string };
  date?: string;
}

export interface BDLGamesResponse {
  data: BDLGame[];
  meta?: { next_cursor?: number; per_page?: number };
}

export class BDLAuthError extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, endpoint: string) {
    super(
      statusCode === 401
        ? `BallDontLie: missing or invalid API key (401) for ${endpoint}`
        : `BallDontLie: plan does not include WNBA data (403) for ${endpoint} — upgrade your plan at https://www.balldontlie.io/`
    );
    this.name = "BDLAuthError";
    this.statusCode = statusCode;
  }
}

export class BDLApiError extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, endpoint: string, detail: string) {
    super(`BallDontLie request failed (${statusCode}) for ${endpoint}: ${detail}`);
    this.name = "BDLApiError";
    this.statusCode = statusCode;
  }
}

function getBDLApiKey(): string | undefined {
  return process.env.BALLDONTLIE_API_KEY;
}

function makeHeaders(): Record<string, string> {
  const key = getBDLApiKey();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (key) {
    headers["Authorization"] = key;
  }
  return headers;
}

async function checkResponse(response: Response, endpoint: string): Promise<void> {
  if (response.ok) return;
  if (response.status === 401 || response.status === 403) {
    throw new BDLAuthError(response.status, endpoint);
  }
  let detail = response.statusText;
  try {
    const body = await response.text();
    if (body) detail = body;
  } catch {
  }
  throw new BDLApiError(response.status, endpoint, detail);
}

export async function fetchWnbaBoxScores(gameId: string): Promise<BDLPlayerStats[]> {
  const endpoint = `/wnba/v1/player_stats?game_ids[]=${gameId}`;
  const url = `${WNBA_BASE_URL}/player_stats?game_ids[]=${gameId}&per_page=100`;
  const response = await fetch(url, { headers: makeHeaders() });
  await checkResponse(response, endpoint);
  const json = (await response.json()) as BDLBoxScoreResponse;
  return json.data ?? [];
}

export async function fetchWnbaGames(gameIds: string[]): Promise<BDLGame[]> {
  if (gameIds.length === 0) return [];
  const params = gameIds.map((id) => `game_ids[]=${id}`).join("&");
  const endpoint = `/wnba/v1/games?${params}`;
  const url = `${WNBA_BASE_URL}/games?${params}`;
  const response = await fetch(url, { headers: makeHeaders() });
  await checkResponse(response, endpoint);
  const json = (await response.json()) as BDLGamesResponse;
  return json.data ?? [];
}

/**
 * Convert a BDL ISO date string (UTC) to a YYYY-MM-DD date in US Eastern time.
 *
 * BDL stores game times in UTC. WNBA evening games (≥ 8 pm ET) cross midnight
 * UTC, so BDL labels them with the *next* UTC calendar day. This function maps
 * that UTC timestamp back to the correct ET calendar date so we can match games
 * to the right slate day.
 *
 * Example: "2026-08-13T02:00:00.000Z" (10 pm ET on Aug 12) → "2026-08-12"
 */
export function bdlDateToETDate(bdlDateISO: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(bdlDateISO));
}

/**
 * Fetch WNBA games for a given US Eastern calendar date.
 *
 * BDL filters by UTC date, but WNBA evening games (≥ 8 pm ET, ≥ midnight UTC)
 * get labeled with the *next* UTC day. To catch them we query BDL for both
 * `date` and `date + 1 UTC day`, then filter by converting each game's BDL
 * timestamp back to Eastern time.
 */
export async function fetchWnbaGamesByDate(date: string): Promise<BDLGame[]> {
  // Compute the next UTC calendar day so late-night ET games are included.
  const [y, m, d] = date.split("-").map(Number);
  const nextDay = new Date(Date.UTC(y!, m! - 1, d! + 1)).toISOString().slice(0, 10);

  const endpoint = `/wnba/v1/games?start_date=${date}&end_date=${nextDay}&per_page=100`;
  const url = `${WNBA_BASE_URL}/games?start_date=${date}&end_date=${nextDay}&per_page=100`;
  const response = await fetch(url, { headers: makeHeaders() });
  await checkResponse(response, endpoint);
  const json = (await response.json()) as BDLGamesResponse;

  // Keep only games whose BDL UTC timestamp falls on `date` in ET.
  return (json.data ?? []).filter((g) => bdlDateToETDate(g.date) === date);
}

/**
 * BDL status strings fall into three categories:
 *
 *  - Scheduled: clock strings like "7:00 pm ET", "7:00 pm EDT", "7:00 pm EST".
 *    These contain ":" but must be classified as "scheduled", not "live".
 *    Checked FIRST so the colon test below does not misclassify them.
 *
 *  - Final:  "Final", "Final/OT", "post"
 *
 *  - Live:   "In Progress", "Halftime", score strings like "Q3 5:32"
 *            (any remaining status containing ":")
 */
export function mapBDLStatusToInternal(bdlStatus: string): "scheduled" | "live" | "final" {
  const s = bdlStatus.toLowerCase().trim();

  // Clock strings: "7:00 pm ET", "7:00 pm EDT", "7:00 pm EST", "12:30 am et", …
  // Pattern: digit(s) colon digit{2} space am/pm (optional ET/EST/EDT)
  if (/^\d{1,2}:\d{2}\s+(am|pm)(\s+(et|est|edt))?$/i.test(s)) return "scheduled";

  if (s === "final" || s.startsWith("final/") || s === "post") return "final";
  if (s.includes(":") || s === "in progress" || s === "halftime") return "live";
  return "scheduled";
}

export interface MappedStatLine {
  externalPlayerId: number;
  playerName: string;
  pts: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  oreb: number;
  fga: number;
  fta: number;
}

export function mapBDLStatsToInternal(stats: BDLPlayerStats): MappedStatLine {
  return {
    externalPlayerId: stats.player.id,
    playerName: `${stats.player.first_name} ${stats.player.last_name}`,
    pts: stats.pts ?? 0,
    reb: stats.reb ?? 0,
    ast: stats.ast ?? 0,
    stl: stats.stl ?? 0,
    blk: stats.blk ?? 0,
    tov: stats.turnover ?? 0,
    oreb: stats.oreb ?? 0,
    fga: stats.fga ?? 0,
    fta: stats.fta ?? 0,
  };
}

export interface BDLSeasonAveragesResponse {
  data: Array<{
    player_id: number;
    season: number;
    games_played: number | null;
    pts: number | null;
    reb: number | null;
    ast: number | null;
    stl: number | null;
    blk: number | null;
    fg_pct: number | null;
    fg3_pct: number | null;
    ft_pct: number | null;
    turnover: number | null;
  }>;
}

export interface BDLPlayersResponse {
  data: Array<{
    id: number;
    first_name: string;
    last_name: string;
    position: string;
  }>;
  meta?: { next_cursor?: number };
}

export interface SeasonAverages {
  season: number;
  gamesPlayed: number;
  pts: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  fgPct: number | null;
}

export async function searchWnbaPlayerByName(name: string): Promise<number | null> {
  const endpoint = `/wnba/v1/players?search=${encodeURIComponent(name)}`;
  const url = `${WNBA_BASE_URL}/players?search=${encodeURIComponent(name)}&per_page=25`;
  const response = await fetch(url, { headers: makeHeaders() });
  await checkResponse(response, endpoint);
  const json = (await response.json()) as BDLPlayersResponse;
  if (!json.data || json.data.length === 0) return null;
  const nameLower = name.toLowerCase();
  const exact = json.data.find(
    (p) => `${p.first_name} ${p.last_name}`.toLowerCase() === nameLower
  );
  if (exact) return exact.id;
  return json.data[0]!.id;
}

export async function fetchWnbaCareerAverages(
  bdlPlayerId: number,
  seasons: number[]
): Promise<SeasonAverages[]> {
  const results: SeasonAverages[] = [];
  for (const season of seasons) {
    const endpoint = `/wnba/v1/season_averages?season=${season}&player_ids[]=${bdlPlayerId}`;
    const url = `${WNBA_BASE_URL}/season_averages?season=${season}&player_ids[]=${bdlPlayerId}`;
    try {
      const response = await fetch(url, { headers: makeHeaders() });
      if (!response.ok) continue;
      const json = (await response.json()) as BDLSeasonAveragesResponse;
      if (!json.data || json.data.length === 0) continue;
      const row = json.data[0]!;
      results.push({
        season,
        gamesPlayed: row.games_played ?? 0,
        pts: row.pts ?? 0,
        reb: row.reb ?? 0,
        ast: row.ast ?? 0,
        stl: row.stl ?? 0,
        blk: row.blk ?? 0,
        fgPct: row.fg_pct ?? null,
      });
    } catch {
      continue;
    }
  }
  return results.sort((a, b) => b.season - a.season);
}
