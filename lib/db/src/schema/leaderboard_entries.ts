import { pgTable, serial, integer, text, numeric, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export const leaderboardEntriesTable = pgTable("leaderboard_entries", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id),
  leagueId: integer("league_id"), // null = global
  scope: text("scope").notNull().default("global"), // 'global' or league_id as string
  totalScore: numeric("total_score", { precision: 10, scale: 2 }).default("0"),
  rank: integer("rank"),
  weekOf: date("week_of").notNull(),
});

export const insertLeaderboardEntrySchema = createInsertSchema(leaderboardEntriesTable).omit({ id: true });
export type InsertLeaderboardEntry = z.infer<typeof insertLeaderboardEntrySchema>;
export type LeaderboardEntry = typeof leaderboardEntriesTable.$inferSelect;
