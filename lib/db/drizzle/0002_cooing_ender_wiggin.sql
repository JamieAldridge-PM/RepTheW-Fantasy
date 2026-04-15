CREATE TABLE "futures_markets" (
        "id" serial PRIMARY KEY NOT NULL,
        "season" integer NOT NULL,
        "category" text NOT NULL,
        "title" text NOT NULL,
        "description" text,
        "is_active" boolean DEFAULT true NOT NULL,
        "is_resolved" boolean DEFAULT false NOT NULL,
        "winner_candidate_id" integer
);
--> statement-breakpoint
CREATE TABLE "futures_candidates" (
        "id" serial PRIMARY KEY NOT NULL,
        "market_id" integer NOT NULL,
        "name" text NOT NULL,
        "team" text,
        "position" text,
        "is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "futures_odds_snapshots" (
        "id" serial PRIMARY KEY NOT NULL,
        "candidate_id" integer NOT NULL,
        "implied_probability" numeric(5, 2) NOT NULL,
        "recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_futures_picks" (
        "id" serial PRIMARY KEY NOT NULL,
        "user_id" integer NOT NULL,
        "market_id" integer NOT NULL,
        "candidate_id" integer NOT NULL,
        "prob_at_lock" numeric(5, 2) NOT NULL,
        "locked_at" timestamp with time zone DEFAULT now() NOT NULL,
        CONSTRAINT "user_futures_picks_user_market_unique" UNIQUE("user_id","market_id")
);
--> statement-breakpoint
ALTER TABLE "futures_candidates" ADD CONSTRAINT "futures_candidates_market_id_futures_markets_id_fk" FOREIGN KEY ("market_id") REFERENCES "public"."futures_markets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "futures_odds_snapshots" ADD CONSTRAINT "futures_odds_snapshots_candidate_id_futures_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."futures_candidates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_futures_picks" ADD CONSTRAINT "user_futures_picks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_futures_picks" ADD CONSTRAINT "user_futures_picks_market_id_futures_markets_id_fk" FOREIGN KEY ("market_id") REFERENCES "public"."futures_markets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_futures_picks" ADD CONSTRAINT "user_futures_picks_candidate_id_futures_candidates_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."futures_candidates"("id") ON DELETE no action ON UPDATE no action;
