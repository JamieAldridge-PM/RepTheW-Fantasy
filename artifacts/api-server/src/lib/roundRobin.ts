import { db as defaultDb } from "@workspace/db";
import { leagueMatchupSchedulesTable } from "@workspace/db";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

export type RoundRobinMatchup =
  | { type: "match"; userAId: number; userBId: number }
  | { type: "bye"; byeUserId: number };

export type RoundRobinRound = RoundRobinMatchup[];

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function generateRoundRobin(memberIds: number[]): RoundRobinRound[] {
  if (memberIds.length < 2) return [];

  const ids = shuffle([...memberIds]);

  const slots: (number | null)[] =
    ids.length % 2 === 0 ? [...ids] : [...ids, null];

  const n = slots.length;
  const rounds: RoundRobinRound[] = [];
  const rotating = slots.slice(1);

  for (let round = 0; round < n - 1; round++) {
    const current = [slots[0], ...rotating];
    const matchups: RoundRobinMatchup[] = [];

    for (let i = 0; i < n / 2; i++) {
      const a = current[i];
      const b = current[n - 1 - i];
      if (a === null) {
        matchups.push({ type: "bye", byeUserId: b as number });
      } else if (b === null) {
        matchups.push({ type: "bye", byeUserId: a as number });
      } else {
        matchups.push({ type: "match", userAId: a, userBId: b });
      }
    }

    rounds.push(matchups);
    rotating.unshift(rotating.pop()!);
  }

  return rounds;
}

export async function generateAndStoreSchedule(
  leagueId: number,
  memberIds: number[],
  dbOverride?: PostgresJsDatabase<Record<string, never>>
): Promise<void> {
  const database = dbOverride ?? defaultDb;

  await database
    .delete(leagueMatchupSchedulesTable)
    .where(
      and(
        eq(leagueMatchupSchedulesTable.leagueId, leagueId),
        eq(leagueMatchupSchedulesTable.isPlayed, false)
      )
    );

  if (memberIds.length < 2) return;

  const rounds = generateRoundRobin(memberIds);

  const rows = rounds.flatMap((round, roundIndex) =>
    round.map((matchup) => ({
      leagueId,
      roundNumber: roundIndex + 1,
      userAId: matchup.type === "match" ? matchup.userAId : null,
      userBId: matchup.type === "match" ? matchup.userBId : null,
      byeUserId: matchup.type === "bye" ? matchup.byeUserId : null,
      slateId: null,
      isPlayed: false,
    }))
  );

  if (rows.length > 0) {
    await database.insert(leagueMatchupSchedulesTable).values(rows);
  }
}
