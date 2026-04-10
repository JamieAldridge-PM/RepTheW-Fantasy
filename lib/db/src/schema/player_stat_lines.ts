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
  oreb: integer("oreb").default(0).notNull(),
  fga: integer("fga").default(0).notNull(),
  fta: integer("fta").default(0).notNull(),
  q1Pts: integer("q1_pts").default(0).notNull(),
  q2Pts: integer("q2_pts").default(0).notNull(),
  q3Pts: integer("q3_pts").default(0).notNull(),
  q4Pts: integer("q4_pts").default(0).notNull(),
  clutchPts: integer("clutch_pts").default(0).notNull(),
  clutchReb: integer("clutch_reb").default(0).notNull(),
  clutchAst: integer("clutch_ast").default(0).notNull(),
  clutchStl: integer("clutch_stl").default(0).notNull(),
  clutchBlk: integer("clutch_blk").default(0).notNull(),
  clutchTov: integer("clutch_tov").default(0).notNull(),
  fantasyScore: numeric("fantasy_score", { precision: 10, scale: 2 }),
});

export const insertPlayerStatLineSchema = createInsertSchema(playerStatLinesTable).omit({ id: true });
export type InsertPlayerStatLine = z.infer<typeof insertPlayerStatLineSchema>;
export type PlayerStatLine = typeof playerStatLinesTable.$inferSelect;
