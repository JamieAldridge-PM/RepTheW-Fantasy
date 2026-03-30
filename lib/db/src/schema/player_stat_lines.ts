import { pgTable, serial, integer, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { playersTable } from "./players";
import { gamesTable } from "./games";

export const playerStatLinesTable = pgTable("player_stat_lines", {
  id: serial("id").primaryKey(),
  playerId: integer("player_id").notNull().references(() => playersTable.id),
  gameId: integer("game_id").notNull().references(() => gamesTable.id),
  pts: integer("pts").default(0).notNull(),
  reb: integer("reb").default(0).notNull(),
  ast: integer("ast").default(0).notNull(),
  stl: integer("stl").default(0).notNull(),
  blk: integer("blk").default(0).notNull(),
  tov: integer("tov").default(0).notNull(),
  fantasyScore: numeric("fantasy_score", { precision: 10, scale: 2 }),
});

export const insertPlayerStatLineSchema = createInsertSchema(playerStatLinesTable).omit({ id: true });
export type InsertPlayerStatLine = z.infer<typeof insertPlayerStatLineSchema>;
export type PlayerStatLine = typeof playerStatLinesTable.$inferSelect;
