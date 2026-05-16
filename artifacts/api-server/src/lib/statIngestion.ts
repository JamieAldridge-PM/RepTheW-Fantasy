import { db } from "@workspace/db";
import { gamesTable, playersTable } from "@workspace/db";
import { eq, or, and, lte, gte, isNotNull } from "drizzle-orm";
import { logger } from "./logger";
import {
  fetchWnbaBoxScores,
  fetchWnbaGames,
  mapBDLStatusToInternal,
  mapBDLStatsToInternal,
  BDLAuthError,
} from "./balldontlie";
import { upsertStatLines } from "./upsertStatLines";
import { checkAndResolveCompletedSlates } from "./slateAutoAdvance";

const POLL_INTERVAL_MS = parseInt(process.env.STAT_POLL_INTERVAL_MS ?? "60000", 10);
const ACTIVE_WINDOW_HOURS = 4;

export interface IngestionStatus {
  isRunning: boolean;
  lastRunAt: string | null;
  lastRunError: string | null;
  lastRunErrorKind: "auth" | "api" | "internal" | null;
  trackedGameIds: number[];
  trackedExternalIds: string[];
}

export class StatIngestionService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastRunAt: Date | null = null;
  private lastRunError: string | null = null;
  private lastRunErrorKind: "auth" | "api" | "internal" | null = null;
  private trackedGameIds: number[] = [];
  private trackedExternalIds: string[] = [];
  private isPolling = false;

  start(): void {
    if (this.timer !== null) return;
    logger.info("StatIngestionService: starting polling service");
    this.timer = setInterval(() => { void this.tick().catch(() => {}); }, POLL_INTERVAL_MS);
    void this.tick().catch(() => {});
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
      logger.info("StatIngestionService: stopped");
    }
  }

  getStatus(): IngestionStatus {
    return {
      isRunning: this.timer !== null,
      lastRunAt: this.lastRunAt?.toISOString() ?? null,
      lastRunError: this.lastRunError,
      lastRunErrorKind: this.lastRunErrorKind,
      trackedGameIds: [...this.trackedGameIds],
      trackedExternalIds: [...this.trackedExternalIds],
    };
  }

  private async tick(): Promise<void> {
    if (this.isPolling) return;
    this.isPolling = true;
    try {
      await this.poll();
      this.lastRunError = null;
      this.lastRunErrorKind = null;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.lastRunError = message;
      if (err instanceof BDLAuthError) {
        this.lastRunErrorKind = "auth";
        logger.error({ err, statusCode: err.statusCode }, "StatIngestionService: BallDontLie auth/plan error — check BALLDONTLIE_API_KEY and plan tier");
        this.lastRunAt = new Date();
        this.isPolling = false;
        throw err;
      } else {
        this.lastRunErrorKind = "internal";
        logger.error({ err }, "StatIngestionService: poll error");
      }
    } finally {
      this.lastRunAt = new Date();
      this.isPolling = false;
    }
  }

  private async poll(): Promise<void> {
    const now = new Date();
    const windowStart = new Date(now.getTime() - ACTIVE_WINDOW_HOURS * 60 * 60 * 1000);

    const activeGames = await db
      .select()
      .from(gamesTable)
      .where(
        and(
          or(
            eq(gamesTable.status, "live"),
            eq(gamesTable.status, "scheduled")
          ),
          lte(gamesTable.tipOffAt, now),
          gte(gamesTable.tipOffAt, windowStart),
          isNotNull(gamesTable.externalId)
        )
      );

    this.trackedGameIds = activeGames.map((g) => g.id);
    this.trackedExternalIds = activeGames
      .map((g) => g.externalId)
      .filter((id): id is string => id !== null);

    if (activeGames.length === 0) {
      logger.debug("StatIngestionService: no active games, skipping box score fetch");
    } else {
      logger.info(
        { gameCount: activeGames.length, gameIds: this.trackedGameIds },
        "StatIngestionService: polling box scores"
      );

      const bdlStatusMap = await this.fetchGameStatuses(this.trackedExternalIds);

      for (const game of activeGames) {
        if (!game.externalId) continue;
        try {
          await this.ingestGame(game.id, game.externalId, bdlStatusMap);
        } catch (err) {
          logger.error({ err, gameId: game.id, externalId: game.externalId }, "StatIngestionService: failed to ingest game");
        }
      }
    }

    // After processing game stats, check if any slate's games all reached
    // "final" status — if so, run the H2H resolution job automatically.
    await this.checkSlateResolution();
  }

  private async fetchGameStatuses(externalIds: string[]): Promise<Map<string, "scheduled" | "live" | "final">> {
    const result = new Map<string, "scheduled" | "live" | "final">();
    try {
      const games = await fetchWnbaGames(externalIds);
      for (const g of games) {
        result.set(String(g.id), mapBDLStatusToInternal(g.status));
      }
    } catch (err) {
      if (err instanceof BDLAuthError) {
        throw err;
      }
      logger.warn({ err }, "StatIngestionService: could not fetch game statuses");
    }
    return result;
  }

  private async ingestGame(
    localGameId: number,
    externalId: string,
    bdlStatusMap: Map<string, "scheduled" | "live" | "final">
  ): Promise<void> {
    const bdlStats = await fetchWnbaBoxScores(externalId);

    const bdlStatus = bdlStatusMap.get(externalId);

    if (bdlStatus === "live" || bdlStatus === "final") {
      const currentGame = await db
        .select({ status: gamesTable.status })
        .from(gamesTable)
        .where(eq(gamesTable.id, localGameId));

      const currentStatus = currentGame[0]?.status;

      if (bdlStatus !== currentStatus) {
        await db
          .update(gamesTable)
          .set({ status: bdlStatus })
          .where(eq(gamesTable.id, localGameId));

        logger.info(
          { localGameId, externalId, oldStatus: currentStatus, newStatus: bdlStatus },
          "StatIngestionService: updated game status"
        );
      }
    }

    if (bdlStats.length === 0) {
      logger.debug({ localGameId, externalId }, "StatIngestionService: no box score data yet");
      return;
    }

    const allPlayers = await db.select().from(playersTable);
    const playersByName = new Map<string, number>();
    for (const p of allPlayers) {
      playersByName.set(p.name.toLowerCase(), p.id);
    }

    const statLines: Parameters<typeof upsertStatLines>[1] = [];

    for (const bdlStat of bdlStats) {
      const mapped = mapBDLStatsToInternal(bdlStat);
      const playerName = mapped.playerName.toLowerCase();
      const playerId = playersByName.get(playerName);

      if (!playerId) {
        logger.debug(
          { playerName: mapped.playerName },
          "StatIngestionService: no matching local player, skipping"
        );
        continue;
      }

      statLines.push({
        playerId,
        pts: mapped.pts,
        reb: mapped.reb,
        ast: mapped.ast,
        stl: mapped.stl,
        blk: mapped.blk,
        tov: mapped.tov,
        oreb: mapped.oreb,
        fga: mapped.fga,
        fta: mapped.fta,
      });
    }

    if (statLines.length > 0) {
      const result = await upsertStatLines(localGameId, statLines);
      logger.info(
        { localGameId, externalId, ...result },
        "StatIngestionService: upserted stat lines"
      );
    }
  }

  /**
   * Called at the end of each poll cycle. Checks if any slate whose games
   * were being tracked has now reached a fully-final state, and if so
   * triggers the H2H resolution job automatically.
   */
  private async checkSlateResolution(): Promise<void> {
    try {
      const resolved = await checkAndResolveCompletedSlates();
      if (resolved.length > 0) {
        logger.info(
          { resolvedSlateIds: resolved },
          "StatIngestionService: auto-advanced H2H round(s) for completed slate(s)"
        );
      }
    } catch (err) {
      logger.error({ err }, "StatIngestionService: slate auto-advance check failed");
    }
  }
}

export const statIngestionService = new StatIngestionService();
