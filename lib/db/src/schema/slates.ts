import { pgTable, serial, date, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const slatesTable = pgTable("slates", {
  id: serial("id").primaryKey(),
  gameDate: date("game_date").notNull().unique(),
  gameIds: jsonb("game_ids").$type<number[]>().default([]),
});

export const insertSlateSchema = createInsertSchema(slatesTable).omit({ id: true });
export type InsertSlate = z.infer<typeof insertSlateSchema>;
export type Slate = typeof slatesTable.$inferSelect;
