import { pgTable, serial, integer, timestamp, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";
import { slatesTable } from "./slates";

export const lineupsTable = pgTable("lineups", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id),
  slateId: integer("slate_id").notNull().references(() => slatesTable.id),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).defaultNow(),
  totalScore: numeric("total_score", { precision: 10, scale: 2 }).default("0"),
});

export const insertLineupSchema = createInsertSchema(lineupsTable).omit({ id: true, submittedAt: true });
export type InsertLineup = z.infer<typeof insertLineupSchema>;
export type Lineup = typeof lineupsTable.$inferSelect;
