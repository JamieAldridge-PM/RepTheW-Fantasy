import { pgTable, serial, text, timestamp, jsonb, boolean, uniqueIndex, check } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { sql } from "drizzle-orm";
import { z } from "zod/v4";

export const AUTH_PROVIDERS = ["phone", "google", "apple"] as const;
export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

export const usersTable = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    username: text("username").notNull().unique(),
    email: text("email").unique(),
    phone: text("phone"),
    authProvider: text("auth_provider"),
    authProviderId: text("auth_provider_id"),
    favoriteTeam: text("favorite_team"),
    favoriteTeams: jsonb("favorite_teams").$type<string[]>().default([]),
    globalOptIn: boolean("global_opt_in").notNull().default(true),
    usernameOnboarded: boolean("username_onboarded").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("users_phone_unique").on(table.phone).where(sql`${table.phone} IS NOT NULL`),
    check(
      "users_auth_provider_check",
      sql`${table.authProvider} IS NULL OR ${table.authProvider} IN ('phone', 'google', 'apple')`
    ),
  ]
);

export const insertUserSchema = createInsertSchema(usersTable).omit({ id: true, createdAt: true });
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof usersTable.$inferSelect;
