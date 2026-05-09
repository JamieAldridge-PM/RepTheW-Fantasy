import { pgTable, serial, integer, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { leaguesTable } from "./leagues";
import { usersTable } from "./users";
import { slatesTable } from "./slates";

export const leagueMatchupSchedulesTable = pgTable("league_matchup_schedules", {
  id: serial("id").primaryKey(),
  leagueId: integer("league_id")
    .notNull()
    .references(() => leaguesTable.id),
  roundNumber: integer("round_number").notNull(),
  userAId: integer("user_a_id").references(() => usersTable.id),
  userBId: integer("user_b_id").references(() => usersTable.id),
  byeUserId: integer("bye_user_id").references(() => usersTable.id),
  slateId: integer("slate_id").references(() => slatesTable.id),
  isPlayed: boolean("is_played").notNull().default(false),
});

export const insertLeagueMatchupScheduleSchema = createInsertSchema(
  leagueMatchupSchedulesTable
).omit({ id: true });
export type InsertLeagueMatchupSchedule = z.infer<typeof insertLeagueMatchupScheduleSchema>;
export type LeagueMatchupSchedule = typeof leagueMatchupSchedulesTable.$inferSelect;
