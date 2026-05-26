# Workspace

## Overview

**Full Court** — a fandom-first WNBA mobile app. Pick 3 players before tip-off and track your fantasy score live during games. Compete on global and friend league leaderboards.

**Brand**: Full Court (Direction B). Coral primary (#FF4D6D), indigo secondary (#2C2A6E), golden accent (#FFD166), cream surface (#FFF8F5), dark background (#18163D). Display font: Plus Jakarta Sans. Body font: Inter.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **Mobile**: Expo (React Native) with expo-router

## Structure

```text
artifacts-monorepo/
├── artifacts/
│   ├── api-server/         # Express API server
│   └── mobile/             # Expo mobile app
├── lib/                    # Shared libraries
│   ├── api-spec/           # OpenAPI spec + Orval codegen config
│   ├── api-client-react/   # Generated React Query hooks
│   ├── api-zod/            # Generated Zod schemas from OpenAPI
│   └── db/                 # Drizzle ORM schema + DB connection
├── scripts/                # Utility scripts
│   └── src/seed.ts         # WNBA player/game seeder
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── tsconfig.json
└── package.json
```

## Database Schema (15 tables)

- **users** — id, username, email, favorite_teams
- **players** — id, name, team, position, is_active (144 WNBA players seeded)
- **player_tier_assignments** — id, player_id, tier (1–4), valid_from, valid_to (date-ranged tier assignments)
- **games** — id, home_team, away_team, tip_off_at, locked_at, status (scheduled/live/final)
- **slates** — id, game_date, game_ids[] (maps games to pick days)
- **lineups** — id, user_id, slate_id, submitted_at, total_score (one per user per slate)
- **lineup_picks** — id, lineup_id, player_id, game_id, position_slot (guard/post/flex), fantasy_score
- **player_stat_lines** — id, player_id, game_id, pts/reb/ast/stl/blk/tov, fantasy_score
- **leagues** — id, name, created_by, invite_code (slug like wn-x4k9)
- **league_members** — id, league_id, user_id, joined_at
- **leaderboard_entries** — id, user_id, league_id, scope, total_score, rank, week_of
- **futures_markets** — id, season, category, title, description, is_active, is_resolved, winner_candidate_id
- **futures_candidates** — id, market_id, name, team, position, is_active
- **futures_odds_snapshots** — id, candidate_id, implied_probability, recorded_at (append-only)
- **user_futures_picks** — id, user_id, market_id, candidate_id, prob_at_lock, locked_at (unique per user+market)

## Fantasy Scoring (WNBA-native)

- Points: 1pt, Rebounds: 1.2pts, Assists: 1.5pts, Steals: 2pts, Blocks: 2pts
- Turnovers: -1pt
- Double-double bonus: +3pts (any two of pts/reb/ast ≥ 10)

## API Routes

- `GET /api/healthz` — health check
- `POST /api/users` — create/get user
- `GET /api/users/:id` — get user
- `GET /api/players` — list players (filter by position, team)
- `GET /api/slates/today` — today's slate with games
- `GET /api/slates/:id` — slate by ID
- `GET /api/games/:id` — game by ID
- `POST /api/lineups` — submit lineup
- `GET /api/lineups/today?userId=X` — user's lineup for today
- `GET /api/leaderboard/global` — global weekly leaderboard
- `GET /api/leaderboard/league/:id` — league leaderboard
- `POST /api/leagues` — create league
- `GET /api/leagues/mine?userId=X` — user's leagues
- `POST /api/leagues/join/:inviteCode` — join league
- `GET /api/leagues/:id` — league with members
- `POST /api/admin/finalize-game` — finalize game, compute fantasy scores

### Futures Routes

- `GET /api/futures/markets` — list all active markets with leader + user pick (requires auth)
- `GET /api/futures/markets/:id/candidates` — full ranked candidate list for a market (requires auth)
- `POST /api/futures/markets/:id/pick` — lock user's pick for a market; 409 if already picked (requires auth)
- `GET /api/futures/my-picks` — all user's locked picks with probability history (requires auth)
- `POST /api/admin/futures/snapshot` — insert probability snapshot for a candidate (requires x-admin-secret)

### Admin Simulator Routes (require x-admin-secret header)

- `GET /api/admin/sim/games?date=YYYY-MM-DD` — search WNBA games by date (via BallDontLie)
- `GET /api/admin/sim/box-score?bdlGameId=X` — fetch player stats for a game (via BallDontLie)
- `POST /api/admin/sim/run` — run quarter-by-quarter simulation for 3 selected players

## Admin Simulator Panel

A web-based dev/testing tool at `/admin-simulator/` for validating the scoring engine with historical WNBA data.

### Flow
1. **Login gate** — enter ADMIN_SECRET to unlock the tool
2. **Game search** — pick a date, search past WNBA games via BallDontLie API
3. **Lineup builder** — browse player roster from the game, click to fill Guard/Forward/Wild Card slots
4. **Simulation playback** — animated Q1→Q4 progression, cumulative stats + fantasy scores, final results card with WIN/LOSS badge

### Key Details
- Admin secret stored in sessionStorage as "admin_secret"
- Sent as x-admin-secret header on all API calls
- Stats distributed across 4 quarters using weighted random spread
- Uses scoreStatLine() engine for per-quarter and cumulative scoring
- WIN threshold: 100 fantasy points (configurable via POST body)

## Mobile Screens (5 tabs)

1. **Home** — Today's slate, game cards, pick status badge
2. **Picks** — Lineup builder (5 position slots: G, G, F, F, C)
3. **Live** — Real-time pick tracker with live scores
4. **Leaderboard** — Global weekly + My Leagues + **Futures** tabs
   - **Futures tab**: 6 market category cards (Championship, Best Record, Worst Record, MVP, ROTY, Comeback)
   - Each card shows leader name + probability, or locked pick + movement if user has picked
   - Tapping a card opens `/app/(tabs)/futures-market` with full ranked candidate list
   - Lock confirmation modal warns pick is permanent; on confirm, card updates to locked state
5. **Profile** — Pick history, stats, settings, **Futures Picks section** (with resolved badge)

## TypeScript & Composite Projects

Every package extends `tsconfig.base.json` which sets `composite: true`. The root `tsconfig.json` lists all packages as project references.

- **Always typecheck from the root** — run `pnpm run typecheck`
- **`emitDeclarationOnly`** — only emit `.d.ts` files during typecheck

## Root Scripts

- `pnpm run build` — runs `typecheck` first, then recursively runs `build` in all packages
- `pnpm run typecheck` — runs `tsc --build --emitDeclarationOnly` using project references
- `pnpm --filter @workspace/db run push` — push schema to database
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API client
- `pnpm --filter @workspace/scripts run seed` — seed WNBA data

## Seed Data

Run `pnpm --filter @workspace/scripts run seed` to populate:
- 144 WNBA players across 12 teams (ATL, CHI, CON, DAL, IND, LV, LA, MIN, NY, PHX, SEA, WAS)
- Games for today and tomorrow with slates

## Feature Flags

### `EXPO_PUBLIC_FUTURES_ENABLED`

Controls visibility of the Futures tab and route in the mobile app.

- **`false`** (production default) — the Futures tab is hidden from the tab bar; navigating directly to `/futures-market` redirects to the home screen.
- **`true`** (local dev default) — the Futures tab appears in the tab bar and `/futures-market` works normally.

Set in `artifacts/mobile/.env.local` for local development. For production builds, leave the var unset or set to `false`.

## Expo / Mobile Workflow Notes

**SDK version**: Expo SDK 55, React Native 0.83.6, `@expo/cli` 55.0.30.

**`--localhost` removed from dev script**: In expo CLI v55, the `--localhost` flag causes Metro to bind to port 8081 (its default) while displaying the configured port in the UI — fooling the Replit health check. The dev script in `artifacts/mobile/package.json` uses `--port $PORT` only. The `REACT_NATIVE_PACKAGER_HOSTNAME=$REPLIT_DEV_DOMAIN` env var already handles hostname advertisement for Expo Go QR code links.

**Nix system deps** (`replit.nix`): `nss` and `glib` are installed to provide `libnspr4.so` and `libglib-2.0.so.0`, which are required by the `@react-native/debugger-shell@0.83.6` binary shipped with React Native 0.83.6. Without these, a non-fatal warning is logged on startup but Metro continues normally. If the warning needs to be silenced fully, the Nix store path containing `libnspr4.so` must be added to `LD_LIBRARY_PATH` in the dev script (see follow-up task #80).
