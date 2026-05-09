import { pgTable, serial, integer, text, timestamp, uniqueIndex, pgEnum } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { sql } from "drizzle-orm";
import { z } from "zod/v4";
import { slatesTable } from "./slates";
import { leaguesTable } from "./leagues";

export const gameSessionTypeEnum = pgEnum("game_session_type", ["global", "league"]);
export const gameSessionStatusEnum = pgEnum("game_session_status", ["pending", "active", "final"]);

export const gameSessionsTable = pgTable(
  "game_sessions",
  {
    id: serial("id").primaryKey(),
    slateId: integer("slate_id")
      .notNull()
      .references(() => slatesTable.id),
    type: gameSessionTypeEnum("type").notNull(),
    leagueId: integer("league_id").references(() => leaguesTable.id),
    status: gameSessionStatusEnum("status").notNull().default("pending"),
    pairHash: text("pair_hash"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("game_sessions_slate_type_no_pair_hash_unique")
      .on(table.slateId, table.type)
      .where(sql`${table.pairHash} IS NULL`),
    uniqueIndex("game_sessions_slate_type_pair_hash_unique")
      .on(table.slateId, table.type, table.pairHash)
      .where(sql`${table.pairHash} IS NOT NULL`),
  ]
);

export const insertGameSessionSchema = createInsertSchema(gameSessionsTable).omit({
  id: true,
  createdAt: true,
});
export type InsertGameSession = z.infer<typeof insertGameSessionSchema>;
export type GameSession = typeof gameSessionsTable.$inferSelect;
