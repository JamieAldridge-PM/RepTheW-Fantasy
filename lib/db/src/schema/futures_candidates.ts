import { pgTable, serial, integer, text, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { futuresMarketsTable } from "./futures_markets";

export const futuresCandidatesTable = pgTable("futures_candidates", {
  id: serial("id").primaryKey(),
  marketId: integer("market_id").notNull().references(() => futuresMarketsTable.id),
  name: text("name").notNull(),
  team: text("team"),
  position: text("position"),
  isActive: boolean("is_active").notNull().default(true),
});

export const insertFuturesCandidateSchema = createInsertSchema(futuresCandidatesTable).omit({ id: true });
export type InsertFuturesCandidate = z.infer<typeof insertFuturesCandidateSchema>;
export type FuturesCandidate = typeof futuresCandidatesTable.$inferSelect;
