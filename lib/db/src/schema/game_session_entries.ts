import { pgTable, serial, integer, numeric, boolean, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { gameSessionsTable } from "./game_sessions";
import { usersTable } from "./users";
import { lineupsTable } from "./lineups";

export const gameSessionEntriesTable = pgTable(
  "game_session_entries",
  {
    id: serial("id").primaryKey(),
    sessionId: integer("session_id")
      .notNull()
      .references(() => gameSessionsTable.id),
    userId: integer("user_id")
      .notNull()
      .references(() => usersTable.id),
    lineupId: integer("lineup_id").references(() => lineupsTable.id),
    finalScore: numeric("final_score", { precision: 10, scale: 2 }),
    rank: integer("rank"),
    isBye: boolean("is_bye").notNull().default(false),
    isForfeit: boolean("is_forfeit").notNull().default(false),
  },
  (table) => [
    uniqueIndex("game_session_entries_session_user_unique").on(table.sessionId, table.userId),
  ]
);

export const insertGameSessionEntrySchema = createInsertSchema(gameSessionEntriesTable).omit({
  id: true,
});
export type InsertGameSessionEntry = z.infer<typeof insertGameSessionEntrySchema>;
export type GameSessionEntry = typeof gameSessionEntriesTable.$inferSelect;
