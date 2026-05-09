import { pgTable, serial, integer, numeric, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { gameSessionsTable } from "./game_sessions";
import { usersTable } from "./users";

export const h2hResultsTable = pgTable("h2h_results", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id")
    .notNull()
    .references(() => gameSessionsTable.id),
  winnerUserId: integer("winner_user_id").references(() => usersTable.id),
  loserUserId: integer("loser_user_id").references(() => usersTable.id),
  winnerScore: numeric("winner_score", { precision: 10, scale: 2 }),
  loserScore: numeric("loser_score", { precision: 10, scale: 2 }),
  isForfeit: boolean("is_forfeit").notNull().default(false),
});

export const insertH2hResultSchema = createInsertSchema(h2hResultsTable).omit({ id: true });
export type InsertH2hResult = z.infer<typeof insertH2hResultSchema>;
export type H2hResult = typeof h2hResultsTable.$inferSelect;
