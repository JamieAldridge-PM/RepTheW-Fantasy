import { pgTable, serial, integer, timestamp, text, check } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { sql } from "drizzle-orm";
import { z } from "zod/v4";
import { leaguesTable } from "./leagues";
import { usersTable } from "./users";

export const leagueMembersTable = pgTable("league_members", {
  id: serial("id").primaryKey(),
  leagueId: integer("league_id").notNull().references(() => leaguesTable.id),
  userId: integer("user_id").notNull().references(() => usersTable.id),
  joinedAt: timestamp("joined_at").defaultNow().notNull(),
  status: text("status").notNull().default("active"),
}, (t) => [
  check("league_members_status_check", sql`${t.status} IN ('active', 'pending')`),
]);

export const insertLeagueMemberSchema = createInsertSchema(leagueMembersTable).omit({ id: true, joinedAt: true });
export type InsertLeagueMember = z.infer<typeof insertLeagueMemberSchema>;
export type LeagueMember = typeof leagueMembersTable.$inferSelect;
