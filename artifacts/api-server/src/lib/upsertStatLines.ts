import { db } from "@workspace/db";
import {
  playerStatLinesTable,
  lineupPicksTable,
  lineupsTable,
  scoreEventsTable,
} from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { scoreStatLine } from "./scoring";

export type StatLineInput = {
  playerId: number;
  pts?: number;
  reb?: number;
  ast?: number;
  stl?: number;
  blk?: number;
  tov?: number;
  oreb?: number;
  fga?: number;
  fta?: number;
  q1Pts?: number;
  q2Pts?: number;
  q3Pts?: number;
  q4Pts?: number;
  clutchPts?: number;
  clutchReb?: number;
  clutchAst?: number;
  clutchStl?: number;
  clutchBlk?: number;
  clutchTov?: number;
};

export async function upsertStatLines(gameId: number, statLines: StatLineInput[]) {
  let statLinesWritten = 0;

  for (const statLine of statLines) {
    const {
      playerId,
      pts = 0,
      reb = 0,
      ast = 0,
      stl = 0,
      blk = 0,
      tov = 0,
      oreb = 0,
      fga = 0,
      fta = 0,
      q1Pts = 0,
      q2Pts = 0,
      q3Pts = 0,
      q4Pts = 0,
      clutchPts = 0,
      clutchReb = 0,
      clutchAst = 0,
      clutchStl = 0,
      clutchBlk = 0,
      clutchTov = 0,
    } = statLine;

    const fullStats = {
      pts,
      reb,
      ast,
      stl,
      blk,
      tov,
      oreb,
      fga,
      fta,
      q1Pts,
      q2Pts,
      q3Pts,
      q4Pts,
      clutchPts,
      clutchReb,
      clutchAst,
      clutchStl,
      clutchBlk,
      clutchTov,
    };

    const { events, fantasyScore } = scoreStatLine(fullStats);
    const fantasyScoreStr = fantasyScore.toString();

    const existing = await db
      .select({ id: playerStatLinesTable.id })
      .from(playerStatLinesTable)
      .where(
        and(
          eq(playerStatLinesTable.playerId, playerId),
          eq(playerStatLinesTable.gameId, gameId)
        )
      );

    let statLineId: number;

    if (existing.length > 0) {
      statLineId = existing[0].id;
      await db
        .update(playerStatLinesTable)
        .set({ ...fullStats, fantasyScore: fantasyScoreStr })
        .where(eq(playerStatLinesTable.id, statLineId));

      await db
        .delete(scoreEventsTable)
        .where(eq(scoreEventsTable.playerStatLineId, statLineId));
    } else {
      const inserted = await db
        .insert(playerStatLinesTable)
        .values({
          playerId,
          gameId,
          ...fullStats,
          fantasyScore: fantasyScoreStr,
        })
        .returning({ id: playerStatLinesTable.id });
      statLineId = inserted[0].id;
    }

    if (events.length > 0) {
      await db.insert(scoreEventsTable).values(
        events.map((e) => ({
          playerStatLineId: statLineId,
          category: e.category,
          eventType: e.eventType,
          points: e.points.toString(),
          description: e.description,
        }))
      );
    }

    await db
      .update(lineupPicksTable)
      .set({ fantasyScore: fantasyScoreStr })
      .where(
        and(
          eq(lineupPicksTable.playerId, playerId),
          eq(lineupPicksTable.gameId, gameId)
        )
      );

    statLinesWritten++;
  }

  const affectedPicks = await db
    .select({ lineupId: lineupPicksTable.lineupId })
    .from(lineupPicksTable)
    .where(eq(lineupPicksTable.gameId, gameId));

  const lineupIds = [...new Set(affectedPicks.map((p) => p.lineupId))];
  let lineupsUpdated = 0;

  for (const lineupId of lineupIds) {
    const picks = await db
      .select({ fantasyScore: lineupPicksTable.fantasyScore })
      .from(lineupPicksTable)
      .where(eq(lineupPicksTable.lineupId, lineupId));

    const total = picks.reduce((sum, pick) => {
      return sum + (parseFloat(pick.fantasyScore ?? "0") || 0);
    }, 0);

    await db
      .update(lineupsTable)
      .set({ totalScore: total.toString() })
      .where(eq(lineupsTable.id, lineupId));

    lineupsUpdated++;
  }

  return { statLinesWritten, lineupsUpdated };
}
