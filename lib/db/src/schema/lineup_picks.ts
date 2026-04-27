import { pgTable, serial, integer, text, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { lineupsTable } from "./lineups";
import { playersTable } from "./players";
import { gamesTable } from "./games";

export const lineupPicksTable = pgTable("lineup_picks", {
  id: serial("id").primaryKey(),
  lineupId: integer("lineup_id").notNull().references(() => lineupsTable.id),
  playerId: integer("player_id").notNull().references(() => playersTable.id),
  gameId: integer("game_id").notNull().references(() => gamesTable.id),
  positionSlot: text("position_slot").notNull(), // "guard" | "post" | "flex"
  fantasyScore: numeric("fantasy_score", { precision: 10, scale: 2 }),
});

export const insertLineupPickSchema = createInsertSchema(lineupPicksTable).omit({ id: true, fantasyScore: true });
export type InsertLineupPick = z.infer<typeof insertLineupPickSchema>;
export type LineupPick = typeof lineupPicksTable.$inferSelect;
