import { pgTable, serial, integer, numeric, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { futuresCandidatesTable } from "./futures_candidates";

export const futuresOddsSnapshotsTable = pgTable("futures_odds_snapshots", {
  id: serial("id").primaryKey(),
  candidateId: integer("candidate_id").notNull().references(() => futuresCandidatesTable.id),
  impliedProbability: numeric("implied_probability", { precision: 5, scale: 2 }).notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertFuturesOddsSnapshotSchema = createInsertSchema(futuresOddsSnapshotsTable).omit({ id: true });
export type InsertFuturesOddsSnapshot = z.infer<typeof insertFuturesOddsSnapshotSchema>;
export type FuturesOddsSnapshot = typeof futuresOddsSnapshotsTable.$inferSelect;
