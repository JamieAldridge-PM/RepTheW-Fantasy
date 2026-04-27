import { pgTable, serial, integer, date, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { playersTable } from "./players";

export const playerTierAssignmentsTable = pgTable(
  "player_tier_assignments",
  {
    id: serial("id").primaryKey(),
    playerId: integer("player_id")
      .notNull()
      .references(() => playersTable.id),
    tier: integer("tier").notNull(),
    validFrom: date("valid_from").notNull(),
    validTo: date("valid_to"),
  },
  (table) => [check("tier_range_check", sql`${table.tier} BETWEEN 1 AND 4`)]
);

export const insertPlayerTierAssignmentSchema = createInsertSchema(
  playerTierAssignmentsTable
).omit({ id: true });
export type InsertPlayerTierAssignment = z.infer<
  typeof insertPlayerTierAssignmentSchema
>;
export type PlayerTierAssignment =
  typeof playerTierAssignmentsTable.$inferSelect;
