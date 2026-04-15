import { pgTable, serial, integer, numeric, timestamp, unique } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";
import { futuresMarketsTable } from "./futures_markets";
import { futuresCandidatesTable } from "./futures_candidates";

export const userFuturesPicksTable = pgTable("user_futures_picks", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id),
  marketId: integer("market_id").notNull().references(() => futuresMarketsTable.id),
  candidateId: integer("candidate_id").notNull().references(() => futuresCandidatesTable.id),
  probAtLock: numeric("prob_at_lock", { precision: 5, scale: 2 }).notNull(),
  lockedAt: timestamp("locked_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("user_futures_picks_user_market_unique").on(table.userId, table.marketId),
]);

export const insertUserFuturesPickSchema = createInsertSchema(userFuturesPicksTable).omit({ id: true });
export type InsertUserFuturesPick = z.infer<typeof insertUserFuturesPickSchema>;
export type UserFuturesPick = typeof userFuturesPicksTable.$inferSelect;
