import { db, gamesTable, slatesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  fetchWnbaGamesByDate,
  mapBDLStatusToInternal,
  BDLAuthError,
  type BDLGame,
} from "./balldontlie";
import { logger } from "./logger";

const IMPORT_INTERVAL_MS = 6 * 60 * 60 * 1000; // re-import every 6 hours

function todayDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Parse a BDL scheduled-game status string like "7:00 pm ET" into a UTC Date.
 * Falls back to 23:00 UTC (7 pm EDT) if parsing fails.
 */
function parseTipOffAt(dateStr: string, bdlStatus: string): Date {
  const match = bdlStatus.match(/(\d{1,2}):(\d{2})\s*(am|pm)\s*(ET|EST|EDT)?/i);
  if (match) {
    let hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2], 10);
    const meridiem = match[3].toLowerCase();
    if (meridiem === "pm" && hours !== 12) hours += 12;
    if (meridiem === "am" && hours === 12) hours = 0;
    // ET during WNBA season (May–Sep) is EDT = UTC-4
    const utcHours = hours + 4;
    const d = new Date(`${dateStr}T00:00:00Z`);
    d.setUTCHours(utcHours, minutes, 0, 0);
    return d;
  }
  // Default: 7 pm EDT = 23:00 UTC
  return new Date(`${dateStr}T23:00:00Z`);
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
    return { date: dateStr, imported: 0, updated: 0, skipped: 0, slateId: null, gameIds: [] };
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
    const tipOffAt = parseTipOffAt(dateStr, bdlGame.status);

    const existing = await db
      .select({ id: gamesTable.id, status: gamesTable.status })
      .from(gamesTable)
      .where(eq(gamesTable.externalId, externalId));

    if (existing.length > 0) {
      const localGame = existing[0];
      gameIds.push(localGame.id);

      if (localGame.status !== status) {
        await db
          .update(gamesTable)
          .set({ status })
          .where(eq(gamesTable.externalId, externalId));
        logger.debug({ externalId, oldStatus: localGame.status, newStatus: status }, "DailyGameImport: updated game status");
        updated++;
      } else {
        skipped++;
      }
    } else {
      const inserted = await db
        .insert(gamesTable)
        .values({ homeTeam, awayTeam, tipOffAt, status, externalId })
        .returning({ id: gamesTable.id });
      const newId = inserted[0].id;
      gameIds.push(newId);
      logger.info({ externalId, homeTeam, awayTeam, status, tipOffAt }, "DailyGameImport: inserted new game");
      imported++;
    }
  }

  // Upsert slate for this date, merging any pre-existing game IDs (e.g. demo sim game)
  const existingSlate = await db
    .select({ id: slatesTable.id, gameIds: slatesTable.gameIds })
    .from(slatesTable)
    .where(eq(slatesTable.gameDate, dateStr));

  let slateId: number;
  if (existingSlate.length > 0) {
    const currentIds = (existingSlate[0].gameIds as number[]) ?? [];
    const merged = [...new Set([...currentIds, ...gameIds])];
    await db
      .update(slatesTable)
      .set({ gameIds: merged })
      .where(eq(slatesTable.id, existingSlate[0].id));
    slateId = existingSlate[0].id;
    logger.info({ date: dateStr, slateId, gameIds: merged }, "DailyGameImport: updated slate");
  } else {
    const inserted = await db
      .insert(slatesTable)
      .values({ gameDate: dateStr, gameIds })
      .returning({ id: slatesTable.id });
    slateId = inserted[0].id;
    logger.info({ date: dateStr, slateId, gameIds }, "DailyGameImport: created slate");
  }

  return { date: dateStr, imported, updated, skipped, slateId, gameIds };
}

export interface DailyGameImportStatus {
  isRunning: boolean;
  lastRunAt: string | null;
  lastRunError: string | null;
  lastResult: ImportResult | null;
}

export class DailyGameImportService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastRunAt: Date | null = null;
  private lastRunError: string | null = null;
  private lastResult: ImportResult | null = null;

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
    const date = dateStr ?? todayDateString();
    return this.runForDate(date);
  }

  getStatus(): DailyGameImportStatus {
    return {
      isRunning: this.timer !== null,
      lastRunAt: this.lastRunAt?.toISOString() ?? null,
      lastRunError: this.lastRunError,
      lastResult: this.lastResult,
    };
  }

  private async run(): Promise<void> {
    const date = todayDateString();
    try {
      this.lastResult = await this.runForDate(date);
      this.lastRunError = null;
    } catch (err) {
      this.lastRunError = err instanceof Error ? err.message : String(err);
    } finally {
      this.lastRunAt = new Date();
    }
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
