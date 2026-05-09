import { pgTable, serial, integer, numeric, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { leaguesTable } from "./leagues";
import { usersTable } from "./users";

export const leagueStandingsTable = pgTable(
  "league_standings",
  {
    id: serial("id").primaryKey(),
    leagueId: integer("league_id")
      .notNull()
      .references(() => leaguesTable.id),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id),
    wins: integer("wins").notNull().default(0),
    losses: integer("losses").notNull().default(0),
    byes: integer("byes").notNull().default(0),
    forfeitsReceived: integer("forfeits_received").notNull().default(0),
    totalScore: numeric("total_score", { precision: 10, scale: 2 }).notNull().default("0"),
    currentStreak: integer("current_streak").notNull().default(0),
  },
  (table) => [
    uniqueIndex("league_standings_league_user_unique").on(table.leagueId, table.userId),
  ]
);

export const insertLeagueStandingSchema = createInsertSchema(leagueStandingsTable).omit({
  id: true,
});
export type InsertLeagueStanding = z.infer<typeof insertLeagueStandingSchema>;
export type LeagueStanding = typeof leagueStandingsTable.$inferSelect;
