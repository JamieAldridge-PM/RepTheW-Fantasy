import { pgTable, serial, text, integer, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const futuresMarketsTable = pgTable("futures_markets", {
  id: serial("id").primaryKey(),
  season: integer("season").notNull(),
  category: text("category").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  isResolved: boolean("is_resolved").notNull().default(false),
  winnerCandidateId: integer("winner_candidate_id"),
});

export const insertFuturesMarketSchema = createInsertSchema(futuresMarketsTable).omit({ id: true });
export type InsertFuturesMarket = z.infer<typeof insertFuturesMarketSchema>;
export type FuturesMarket = typeof futuresMarketsTable.$inferSelect;
