import { pgTable, serial, integer, numeric, text } from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { playerStatLinesTable } from "./player_stat_lines";

export const scoreEventsTable = pgTable("score_events", {
  id: serial("id").primaryKey(),
  playerStatLineId: integer("player_stat_line_id")
    .notNull()
    .references(() => playerStatLinesTable.id),
  category: text("category").notNull(),
  eventType: text("event_type").notNull(),
  points: numeric("points", { precision: 10, scale: 2 }).notNull(),
  description: text("description").notNull(),
});

export const insertScoreEventSchema = createInsertSchema(scoreEventsTable).omit({ id: true });
export const selectScoreEventSchema = createSelectSchema(scoreEventsTable);
export type InsertScoreEvent = z.infer<typeof insertScoreEventSchema>;
export type ScoreEvent = typeof scoreEventsTable.$inferSelect;
