import { db, gamesTable, slatesTable } from "@workspace/db";
import { eq, inArray, sql } from "drizzle-orm";
import {
  fetchWnbaGamesByDate,
  mapBDLStatusToInternal,
  BDLAuthError,
  type BDLGame,
} from "./balldontlie";
import { logger } from "./logger";

const IMPORT_INTERVAL_MS = 6 * 60 * 60 * 1000; // re-import every 6 hours

/**
 * Catch-up window: how many past days to check for missing slates on each run.
 * A slate is considered "missing" if it has no row in the slates table for that date.
 */
const CATCHUP_DAYS = 3;

/** Intl formatter: resolves the correct UTC offset for America/New_York
 *  automatically, handling both EST (UTC-5) and EDT (UTC-4). */
const etFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Return the current date string (YYYY-MM-DD) in US Eastern time.
 *
 * Uses the IANA "America/New_York" timezone so the offset correctly
 * switches between EST (UTC-5, winter) and EDT (UTC-4, summer) at the
 * standard DST boundaries — not a fixed -4 offset.
 *
 * Example: 2026-06-16T02:00:00Z is 10 pm ET on June 15 → returns "2026-06-15".
 * Example: 2026-01-15T06:00:00Z is 1 am ET on Jan 15 → returns "2026-01-15".
 */
export function easternDateString(now?: Date): string {
  return etFormatter.format(now ?? new Date());
}

/**
 * Return the date string for `daysAhead` days from `now` in US Eastern time.
 *
 * Operates on ET calendar-date components so DST transitions never produce
 * an off-by-one error. Shifting by 24 UTC hours would fail at spring-forward:
 * e.g. at midnight ET on March 9 2026 (04:00 UTC, just after clocks advanced),
 * subtracting 24 UTC hours gives 04:00 UTC March 8 = 11 pm ET on March 7,
 * so it would return March 7 instead of the correct March 8.
 */
export function easternDateStringOffset(daysAhead: number, now?: Date): string {
  // Parse the current ET date string to year/month/day components
  const etDate = easternDateString(now);
  const [year, month, day] = etDate.split("-").map(Number);
  // Add daysAhead calendar days; Date.UTC handles month/year overflow automatically
  return new Date(Date.UTC(year!, month! - 1, day! + daysAhead))
    .toISOString()
    .slice(0, 10);
}

/**
 * Return the UTC-offset hours for America/New_York on a given calendar date.
 * Returns 4 for EDT (summer, UTC-4) and 5 for EST (winter, UTC-5).
 */
function getETOffsetHours(dateStr: string): number {
  // Sample noon UTC on that date — well away from any DST transition edge.
  const probe = new Date(`${dateStr}T17:00:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    timeZoneName: "short",
  }).formatToParts(probe);
  const tzAbbr = parts.find((p) => p.type === "timeZoneName")?.value ?? "";
  return tzAbbr === "EST" ? 5 : 4; // EST = UTC-5, EDT/default = UTC-4
}

/**
 * Parse a BDL status string like "7:00 pm ET" / "7:00 pm EDT" / "7:00 pm EST"
 * into a UTC Date. Returns null when the status is not a parseable time string
 * (e.g. "final", "post"). Exported for unit testing.
 *
 * @internal
 *
 * The UTC offset is determined by:
 *   - Explicit "EDT" in the string → UTC-4
 *   - Explicit "EST" in the string → UTC-5
 *   - "ET" or no qualifier         → date-specific America/New_York offset
 *
 * Returning null for non-time statuses prevents the stored tip-off from being
 * overwritten with a fallback when BDL switches a game's status to "final".
 */
export function parseTipOffAt(dateStr: string, bdlStatus: string): Date | null {
  const match = bdlStatus.match(/(\d{1,2}):(\d{2})\s*(am|pm)\s*(ET|EST|EDT)?/i);
  if (!match) return null;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const meridiem = match[3].toLowerCase();
  const tzAbbr = (match[4] ?? "").toUpperCase();

  if (meridiem === "pm" && hours !== 12) hours += 12;
  if (meridiem === "am" && hours === 12) hours = 0;

  // Determine the UTC offset: honour the explicit abbreviation if provided,
  // otherwise look up the date-specific America/New_York offset.
  const offsetHours =
    tzAbbr === "EDT" ? 4 : tzAbbr === "EST" ? 5 : getETOffsetHours(dateStr);

  const d = new Date(`${dateStr}T00:00:00Z`);
  // setUTCHours handles overflow (e.g. 24 → wraps to next-day midnight)
  d.setUTCHours(hours + offsetHours, minutes, 0, 0);
  return d;
}

/** Default tip-off when BDL has no parseable time: 7 pm ET for the given date. */
function defaultTipOffAt(dateStr: string): Date {
  const offsetHours = getETOffsetHours(dateStr);
  const d = new Date(`${dateStr}T00:00:00Z`);
  // 7 pm ET = 19:00 local; setUTCHours handles the UTC-hour overflow
  d.setUTCHours(19 + offsetHours, 0, 0, 0);
  return d;
}

export interface ImportResult {
  date: string;
  imported: number;
  updated: number;
  skipped: number;
  slateId: number | null;
  gameIds: number[];
}

export async function importGamesForDate(dateStr: string): Promise<ImportResult> {
  logger.info({ date: dateStr }, "DailyGameImport: fetching games from BallDontLie");

  let bdlGames: BDLGame[];
  try {
    bdlGames = await fetchWnbaGamesByDate(dateStr);
  } catch (err) {
    if (err instanceof BDLAuthError) throw err;
    logger.warn({ err, date: dateStr }, "DailyGameImport: BDL fetch failed");
    throw err;
  }

  if (bdlGames.length === 0) {
    logger.info({ date: dateStr }, "DailyGameImport: no WNBA games on BallDontLie for this date");
    // Atomically ensure a slate exists so this date is not flagged as missing
    // on future catch-up runs. ON CONFLICT keeps any pre-existing game_ids
    // (e.g. demo/simulator games) untouched.
    const noGameRows = await db
      .insert(slatesTable)
      .values({ gameDate: dateStr, gameIds: [] })
      .onConflictDoUpdate({
        target: slatesTable.gameDate,
        set: { gameIds: sql`slates.game_ids` }, // keep existing value unchanged
      })
      .returning({ id: slatesTable.id });
    const noGameSlateId = noGameRows[0]?.id ?? null;
    logger.info({ date: dateStr, slateId: noGameSlateId }, "DailyGameImport: ensured empty slate for no-game date");
    return { date: dateStr, imported: 0, updated: 0, skipped: 0, slateId: noGameSlateId, gameIds: [] };
  }

  logger.info({ date: dateStr, count: bdlGames.length }, "DailyGameImport: games found");

  let imported = 0;
  let updated = 0;
  let skipped = 0;
  const gameIds: number[] = [];

  for (const bdlGame of bdlGames) {
    const externalId = String(bdlGame.id);
    const homeTeam = bdlGame.home_team?.abbreviation ?? "UNK";
    const awayTeam = bdlGame.visitor_team?.abbreviation ?? "UNK";
    const status = mapBDLStatusToInternal(bdlGame.status);

    // parsedTipOffAt is non-null only when BDL's status carries a time string
    // (e.g. "7:00 pm ET"). For final/live statuses, it is null — we must NOT
    // overwrite the stored tip-off with a fallback in that case.
    const parsedTipOffAt = parseTipOffAt(dateStr, bdlGame.status);
    // Fallback used only when inserting a brand-new game with no stored time.
    const insertTipOffAt = parsedTipOffAt ?? defaultTipOffAt(dateStr);

    const existing = await db
      .select({ id: gamesTable.id, status: gamesTable.status, tipOffAt: gamesTable.tipOffAt, homeTeam: gamesTable.homeTeam, awayTeam: gamesTable.awayTeam })
      .from(gamesTable)
      .where(eq(gamesTable.externalId, externalId));

    if (existing.length > 0) {
      const localGame = existing[0];
      gameIds.push(localGame.id);

      // Only compare tipOffAt when BDL has an authoritative time for this status.
      // If BDL's status is "final" (no parseable time), leave the stored tipOffAt alone.
      const tipOffChanged =
        parsedTipOffAt !== null &&
        localGame.tipOffAt.getTime() !== parsedTipOffAt.getTime();
      const statusChanged = localGame.status !== status;
      const homeTeamChanged = localGame.homeTeam !== homeTeam;
      const awayTeamChanged = localGame.awayTeam !== awayTeam;

      if (statusChanged || tipOffChanged || homeTeamChanged || awayTeamChanged) {
        const updateFields: Record<string, unknown> = { status, homeTeam, awayTeam };
        if (parsedTipOffAt !== null) updateFields.tipOffAt = parsedTipOffAt;

        await db
          .update(gamesTable)
          .set(updateFields)
          .where(eq(gamesTable.externalId, externalId));
        logger.debug(
          { externalId, statusChanged, tipOffChanged, homeTeamChanged, awayTeamChanged },
          "DailyGameImport: updated existing game"
        );
        updated++;
      } else {
        skipped++;
      }
    } else {
      // Use INSERT ... ON CONFLICT DO NOTHING to guard against concurrent imports
      const inserted = await db
        .insert(gamesTable)
        .values({ homeTeam, awayTeam, tipOffAt: insertTipOffAt, status, externalId })
        .onConflictDoNothing()
        .returning({ id: gamesTable.id });

      if (inserted.length > 0) {
        const newId = inserted[0].id;
        gameIds.push(newId);
        logger.info({ externalId, homeTeam, awayTeam, status, tipOffAt: insertTipOffAt }, "DailyGameImport: inserted new game");
        imported++;
      } else {
        // Conflict occurred — fetch the existing row's id
        const conflicting = await db
          .select({ id: gamesTable.id })
          .from(gamesTable)
          .where(eq(gamesTable.externalId, externalId));
        if (conflicting.length > 0) gameIds.push(conflicting[0].id);
        skipped++;
      }
    }
  }

  // Atomically upsert the slate for this date, merging any pre-existing game IDs
  // (e.g. demo/simulator games) with the ones just imported.
  // Using INSERT … ON CONFLICT DO UPDATE eliminates the read-then-write race
  // that would occur when two concurrent imports run for the same date.
  const slateRows = await db
    .insert(slatesTable)
    .values({ gameDate: dateStr, gameIds })
    .onConflictDoUpdate({
      target: slatesTable.gameDate,
      set: {
        // Merge existing game_ids with the newly imported ones, deduplicating.
        // `slates.game_ids` = existing column value; `excluded.game_ids` = proposed value.
        gameIds: sql`(
          SELECT coalesce(jsonb_agg(DISTINCT val::int ORDER BY val::int), '[]'::jsonb)
          FROM (
            SELECT val FROM jsonb_array_elements_text(slates.game_ids) val
            UNION
            SELECT val FROM jsonb_array_elements_text(excluded.game_ids) val
          ) sub
        )`,
      },
    })
    .returning({ id: slatesTable.id });
  const slateId = slateRows[0].id;
  logger.info({ date: dateStr, slateId, gameIds }, "DailyGameImport: upserted slate");

  return { date: dateStr, imported, updated, skipped, slateId, gameIds };
}

/**
 * Check which of the given dates are missing slates in the DB.
 * A "missing" date has no slate row at all — it was either never imported
 * or the server was down when the import should have run.
 */
async function findMissingDates(dates: string[]): Promise<string[]> {
  if (dates.length === 0) return [];
  const existing = await db
    .select({ gameDate: slatesTable.gameDate })
    .from(slatesTable)
    .where(inArray(slatesTable.gameDate, dates));
  const existingSet = new Set(existing.map((r) => r.gameDate));
  return dates.filter((d) => !existingSet.has(d));
}

export interface RunSummary {
  startedAt: string;
  finishedAt: string;
  success: boolean;
  error: string | null;
  dateResults: ImportResult[];
  catchupDates: string[];
}

export interface DailyGameImportStatus {
  isRunning: boolean;
  lastRunAt: string | null;
  lastRunError: string | null;
  lastRunSummary: RunSummary | null;
}

export class DailyGameImportService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastRunAt: Date | null = null;
  private lastRunError: string | null = null;
  private lastRunSummary: RunSummary | null = null;

  start(): void {
    if (this.timer !== null) return;
    logger.info("DailyGameImport: starting service");
    void this.run();
    this.timer = setInterval(() => { void this.run(); }, IMPORT_INTERVAL_MS);
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
      logger.info("DailyGameImport: stopped");
    }
  }

  async runNow(dateStr?: string): Promise<ImportResult> {
    const date = dateStr ?? easternDateString();
    return this.runForDate(date);
  }

  getStatus(): DailyGameImportStatus {
    return {
      isRunning: this.timer !== null,
      lastRunAt: this.lastRunAt?.toISOString() ?? null,
      lastRunError: this.lastRunError,
      lastRunSummary: this.lastRunSummary,
    };
  }

  private async run(now?: Date): Promise<void> {
    const startedAt = now ?? new Date();
    const today = easternDateString(startedAt);
    const tomorrow = easternDateStringOffset(1, startedAt);

    // Dates to import: always today + tomorrow, plus any recently missed days
    const catchupCandidates: string[] = [];
    for (let i = CATCHUP_DAYS; i >= 1; i--) {
      catchupCandidates.push(easternDateStringOffset(-i, startedAt));
    }

    let catchupDates: string[] = [];
    try {
      catchupDates = await findMissingDates(catchupCandidates);
    } catch (err) {
      logger.warn({ err }, "DailyGameImport: could not determine catch-up dates, skipping catch-up");
    }

    const datesToImport = [...catchupDates, today, tomorrow];
    logger.info({ datesToImport, catchupDates }, "DailyGameImport: starting run");

    const dateResults: ImportResult[] = [];
    let runError: string | null = null;

    for (const date of datesToImport) {
      try {
        const result = await this.runForDate(date);
        dateResults.push(result);
      } catch (err) {
        runError = err instanceof Error ? err.message : String(err);
        logger.error({ err, date }, "DailyGameImport: failed to import date");
        // Propagate BDLAuthError immediately — no point continuing
        if (err instanceof BDLAuthError) break;
      }
    }

    const finishedAt = new Date();
    this.lastRunAt = finishedAt;
    this.lastRunError = runError;
    this.lastRunSummary = {
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      success: runError === null,
      error: runError,
      dateResults,
      catchupDates,
    };
  }

  private async runForDate(date: string): Promise<ImportResult> {
    try {
      const result = await importGamesForDate(date);
      return result;
    } catch (err) {
      if (err instanceof BDLAuthError) {
        logger.error({ err }, "DailyGameImport: BallDontLie auth/plan error — check BALLDONTLIE_API_KEY and plan tier (WNBA data requires All-Star plan or higher)");
      } else {
        logger.error({ err, date }, "DailyGameImport: import failed");
      }
      throw err;
    }
  }
}

export const dailyGameImportService = new DailyGameImportService();
