CREATE TABLE "player_tier_assignments" (
        "id" serial PRIMARY KEY NOT NULL,
        "player_id" integer NOT NULL,
        "tier" integer NOT NULL,
        "valid_from" date NOT NULL,
        "valid_to" date,
        CONSTRAINT "tier_range_check" CHECK ("tier" BETWEEN 1 AND 4)
);
--> statement-breakpoint
ALTER TABLE "player_tier_assignments" ADD CONSTRAINT "player_tier_assignments_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;