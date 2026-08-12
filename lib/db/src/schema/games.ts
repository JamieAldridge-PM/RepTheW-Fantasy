import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// NOTE: a partial unique index on external_id (WHERE external_id IS NOT NULL)
// is applied via the API server's startup migration in
// artifacts/api-server/src/lib/dbStartupMigrations.ts
// rather than here, so that drizzle-kit push does not drop it on future runs.
export const gamesTable = pgTable("games", {
  id: serial("id").primaryKey(),
  homeTeam: text("home_team").notNull(),
  awayTeam: text("away_team").notNull(),
  tipOffAt: timestamp("tip_off_at", { withTimezone: true }).notNull(),
  lockedAt: timestamp("locked_at", { withTimezone: true }),
  status: text("status").notNull().default("scheduled"), // scheduled, live, final
  externalId: text("external_id"),
});

export const insertGameSchema = createInsertSchema(gamesTable).omit({ id: true });
export type InsertGame = z.infer<typeof insertGameSchema>;
export type Game = typeof gamesTable.$inferSelect;
