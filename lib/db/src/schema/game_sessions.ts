import { pgTable, serial, integer, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { slatesTable } from "./slates";
import { leaguesTable } from "./leagues";

export const GAME_SESSION_TYPES = ["global", "league"] as const;
export type GameSessionType = (typeof GAME_SESSION_TYPES)[number];

export const GAME_SESSION_STATUSES = ["pending", "active", "final"] as const;
export type GameSessionStatus = (typeof GAME_SESSION_STATUSES)[number];

export const gameSessionsTable = pgTable(
  "game_sessions",
  {
    id: serial("id").primaryKey(),
    slateId: integer("slate_id")
      .notNull()
      .references(() => slatesTable.id),
    type: text("type").notNull(),
    leagueId: integer("league_id").references(() => leaguesTable.id),
    status: text("status").notNull().default("pending"),
    pairHash: text("pair_hash").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("game_sessions_slate_type_pair_hash_unique").on(
      table.slateId,
      table.type,
      table.pairHash
    ),
  ]
);

export const insertGameSessionSchema = createInsertSchema(gameSessionsTable).omit({
  id: true,
  createdAt: true,
});
export type InsertGameSession = z.infer<typeof insertGameSessionSchema>;
export type GameSession = typeof gameSessionsTable.$inferSelect;
