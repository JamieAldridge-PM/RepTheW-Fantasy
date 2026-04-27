import { db } from "@workspace/db";
import {
  playersTable,
  gamesTable,
  slatesTable,
  lineupPicksTable,
  lineupsTable,
  playerStatLinesTable,
  playerTierAssignmentsTable,
  usersTable,
  leaderboardEntriesTable,
  leaguesTable,
  leagueMembersTable,
} from "@workspace/db";
import { like } from "drizzle-orm";

// ────────────────────────────────────────────────
// SCORING FORMULA
// pts*1 + reb*1.2 + ast*1.5 + stl*2 + blk*2 + tov*(-1) + DD(+3)
// Double-double = 2+ categories ≥ 10 among pts, reb, ast
// ────────────────────────────────────────────────
function calcFantasyScore(
  pts: number,
  reb: number,
  ast: number,
  stl: number,
  blk: number,
  tov: number
): number {
  const dd =
    [pts >= 10, reb >= 10, ast >= 10].filter(Boolean).length >= 2 ? 3 : 0;
  return (
    pts * 1.0 +
    reb * 1.2 +
    ast * 1.5 +
    stl * 2.0 +
    blk * 2.0 +
    tov * -1.0 +
    dd
  );
}

function getWeekOf(): string {
  const now = new Date();
  const day = now.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const monday = new Date(now);
  monday.setDate(now.getDate() + diff);
  return monday.toISOString().split("T")[0];
}

// ────────────────────────────────────────────────
// LIVE STAT LINES  (NY Liberty vs LV Aces – Q3)
// ────────────────────────────────────────────────
const LIVE_STATS: {
  name: string;
  pts: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
}[] = [
  // New York Liberty
  { name: "Sabrina Ionescu",      pts: 18, reb: 4,  ast: 8,  stl: 1, blk: 0, tov: 2 }, // 34.8
  { name: "Breanna Stewart",      pts: 14, reb: 9,  ast: 2,  stl: 1, blk: 2, tov: 1 }, // 32.8
  { name: "Jonquel Jones",        pts: 8,  reb: 7,  ast: 3,  stl: 1, blk: 1, tov: 2 }, // 22.9
  { name: "Courtney Vandersloot", pts: 6,  reb: 2,  ast: 9,  stl: 1, blk: 0, tov: 2 }, // 21.9
  { name: "Leonie Fiebich",       pts: 9,  reb: 3,  ast: 1,  stl: 0, blk: 0, tov: 1 }, // 12.2
  // Las Vegas Aces
  { name: "A'ja Wilson",          pts: 22, reb: 10, ast: 3,  stl: 2, blk: 2, tov: 1 }, // 48.5 + 3 DD
  { name: "Kelsey Plum",          pts: 16, reb: 2,  ast: 5,  stl: 1, blk: 0, tov: 3 }, // 24.9
  { name: "Jackie Young",         pts: 12, reb: 3,  ast: 4,  stl: 2, blk: 0, tov: 1 }, // 24.6
  { name: "Chelsea Gray",         pts: 8,  reb: 3,  ast: 11, stl: 2, blk: 0, tov: 1 }, // 31.1
  { name: "Alysha Clark",         pts: 5,  reb: 4,  ast: 1,  stl: 1, blk: 0, tov: 0 }, // 12.8
];

// ────────────────────────────────────────────────
// DEMO USERS  (fake phones: +1555000000X)
// ────────────────────────────────────────────────
const DEMO_USERS = [
  { username: "AjaFan_LV",       phone: "+15550000001", favoriteTeam: "LV" },
  { username: "WNBADieHard",     phone: "+15550000002", favoriteTeam: "NY" },
  { username: "AcesRider",       phone: "+15550000003", favoriteTeam: "LV" },
  { username: "HoopHead_CC",     phone: "+15550000004", favoriteTeam: "IND" },
  { username: "LibertyFan22",    phone: "+15550000005", favoriteTeam: "NY" },
  { username: "SkyFan_CHI",      phone: "+15550000006", favoriteTeam: "CHI" },
  { username: "BasketballQueen", phone: "+15550000007", favoriteTeam: "MIN" },
  { username: "FeverNation",     phone: "+15550000008", favoriteTeam: "IND" },
  { username: "CourtVision_NY",  phone: "+15550000009", favoriteTeam: "NY" },
  { username: "RookiePicker",    phone: "+15550000010", favoriteTeam: "SEA" },
];

// lineup picks: [guardName, forwardName, flexName]
const USER_PICKS: string[][] = [
  ["Sabrina Ionescu",      "A'ja Wilson",   "Chelsea Gray"],         // AjaFan_LV   → ~114.4
  ["Chelsea Gray",         "A'ja Wilson",   "Breanna Stewart"],      // WNBADieHard → ~112.4
  ["Sabrina Ionescu",      "A'ja Wilson",   "Kelsey Plum"],          // AcesRider   → ~108.2
  ["Kelsey Plum",          "Breanna Stewart", "A'ja Wilson"],        // HoopHead_CC → ~106.2
  ["Courtney Vandersloot", "Breanna Stewart", "A'ja Wilson"],        // LibertyFan22 → ~103.2
  ["Sabrina Ionescu",      "Breanna Stewart", "Chelsea Gray"],       // SkyFan_CHI  → ~98.7
  ["Kelsey Plum",          "Jonquel Jones", "A'ja Wilson"],          // BasketballQueen → ~96.3
  ["Courtney Vandersloot", "A'ja Wilson",   "Jackie Young"],         // FeverNation → ~95.0
  ["Sabrina Ionescu",      "Breanna Stewart", "Jonquel Jones"],      // CourtVision_NY → ~90.5
  ["Jackie Young",         "Jonquel Jones", "Kelsey Plum"],          // RookiePicker → ~72.4
];

async function demoSeed() {
  console.log("🎬 Running Court Vision demo seed...\n");

  // ── 1. Clear dependent tables in FK-safe order ──────────────────────────
  console.log("🧹 Clearing old data...");
  await db.delete(lineupPicksTable);
  await db.delete(playerStatLinesTable);
  await db.delete(lineupsTable);
  await db.delete(leaderboardEntriesTable);
  await db.delete(leagueMembersTable);
  await db.delete(leaguesTable);
  await db.delete(slatesTable);
  await db.delete(gamesTable);
  await db.delete(playerTierAssignmentsTable);
  await db.delete(playersTable);

  // Clear previous demo users (fake phone prefix +1555000000X)
  await db.delete(usersTable).where(like(usersTable.phone, "+1555000000%"));

  // ── 2. Insert players ────────────────────────────────────────────────────
  console.log("👟 Inserting WNBA roster...");
  const players = await db.insert(playersTable).values(wnbaRosters).returning();
  console.log(`   ✅ ${players.length} players`);

  const byName = new Map(players.map((p) => [p.name, p]));

  // ── 2b. Seed tier assignments ─────────────────────────────────────────────
  console.log("🏅 Seeding tier assignments...");
  const tierMap: Record<string, number> = {
    // T1 Elite
    "Sabrina Ionescu": 1, "A'ja Wilson": 1, "Breanna Stewart": 1,
    "Kelsey Plum": 1, "Caitlin Clark": 1,
    // T2 Star
    "Chelsea Gray": 2, "Courtney Vandersloot": 2, "Jackie Young": 2,
    "Jonquel Jones": 2, "Alyssa Thomas": 2, "Aliyah Boston": 2,
    "Arike Ogunbowale": 2, "Dearica Hamby": 2,
    // T3 Starter – all others get T4 by default below
    "Leonie Fiebich": 3, "Alysha Clark": 3, "Angel Reese": 3,
    "Rhyne Howard": 3, "Marina Mabrey": 3, "Tiffany Hayes": 3,
    "DiJonai Carrington": 3, "Kelsey Mitchell": 3,
  };
  const today2 = new Date().toISOString().split("T")[0];
  const tierInserts = players.map((p) => ({
    playerId: p.id,
    tier: tierMap[p.name] ?? 4,
    validFrom: today2,
    validTo: null,
  }));
  await db.insert(playerTierAssignmentsTable).values(tierInserts);
  console.log(`   ✅ ${tierInserts.length} tier assignments`);

  // ── 3. Create today's games ──────────────────────────────────────────────
  console.log("🏀 Creating games...");
  const now = new Date();
  const today = now.toISOString().split("T")[0];
  const tomorrow = new Date(now.getTime() + 86400000).toISOString().split("T")[0];

  const tipOffLive = new Date(now);
  tipOffLive.setHours(19, 0, 0, 0); // 7pm (already started → live)

  const tipOffScheduled = new Date(now);
  tipOffScheduled.setHours(21, 30, 0, 0); // 9:30pm (upcoming)

  const tipOffTomorrow1 = new Date(now.getTime() + 86400000);
  tipOffTomorrow1.setHours(19, 0, 0, 0);

  const tipOffTomorrow2 = new Date(now.getTime() + 86400000);
  tipOffTomorrow2.setHours(21, 0, 0, 0);

  const todayGames = await db
    .insert(gamesTable)
    .values([
      { homeTeam: "NY",  awayTeam: "LV",  tipOffAt: tipOffLive,      status: "live" },
      { homeTeam: "IND", awayTeam: "CHI", tipOffAt: tipOffScheduled, status: "scheduled" },
    ])
    .returning();

  const tomorrowGames = await db
    .insert(gamesTable)
    .values([
      { homeTeam: "SEA", awayTeam: "MIN", tipOffAt: tipOffTomorrow1, status: "scheduled" },
      { homeTeam: "PHX", awayTeam: "LA",  tipOffAt: tipOffTomorrow2, status: "scheduled" },
    ])
    .returning();

  console.log(`   ✅ NY vs LV (LIVE), IND vs CHI (scheduled) + 2 tomorrow`);

  const liveGame = todayGames[0];

  // ── 4. Create slates ─────────────────────────────────────────────────────
  const [todaySlate] = await db
    .insert(slatesTable)
    .values({ gameDate: today, gameIds: todayGames.map((g) => g.id) })
    .returning();

  await db
    .insert(slatesTable)
    .values({ gameDate: tomorrow, gameIds: tomorrowGames.map((g) => g.id) });

  console.log(`   ✅ Slates created for ${today} and ${tomorrow}`);

  // ── 5. Stat lines for the live game ─────────────────────────────────────
  console.log("📊 Adding live stat lines (NY vs LV, Q3)...");
  const statInserts = LIVE_STATS.map((s) => {
    const player = byName.get(s.name);
    if (!player) {
      console.warn(`   ⚠️  Player not found: ${s.name}`);
      return null;
    }
    const fantasyScore = calcFantasyScore(s.pts, s.reb, s.ast, s.stl, s.blk, s.tov).toFixed(2);
    return {
      playerId: player.id,
      gameId: liveGame.id,
      pts: s.pts,
      reb: s.reb,
      ast: s.ast,
      stl: s.stl,
      blk: s.blk,
      tov: s.tov,
      fantasyScore,
    };
  }).filter(Boolean) as {
    playerId: number; gameId: number;
    pts: number; reb: number; ast: number; stl: number; blk: number; tov: number;
    fantasyScore: string;
  }[];

  await db.insert(playerStatLinesTable).values(statInserts);
  console.log(`   ✅ ${statInserts.length} stat lines`);

  // ── 6. Create demo users ─────────────────────────────────────────────────
  console.log("👤 Creating demo users...");
  const createdUsers = await db
    .insert(usersTable)
    .values(
      DEMO_USERS.map((u) => ({
        username: u.username,
        phone: u.phone,
        authProvider: "phone" as const,
        favoriteTeam: u.favoriteTeam,
        favoriteTeams: [],
      }))
    )
    .returning();
  console.log(`   ✅ ${createdUsers.length} demo users`);

  // ── 7. Lineups + picks ───────────────────────────────────────────────────
  console.log("📋 Creating lineups and picks...");

  const scoreMap = new Map<string, number>(
    LIVE_STATS.map((s) => [
      s.name,
      calcFantasyScore(s.pts, s.reb, s.ast, s.stl, s.blk, s.tov),
    ])
  );

  // find which game each player's team is in
  const allGamesToday = todayGames;
  function gameForTeam(team: string) {
    return allGamesToday.find(
      (g) => g.homeTeam === team || g.awayTeam === team
    ) ?? allGamesToday[0];
  }

  const leaderboardData: { userId: number; totalScore: number }[] = [];

  for (let i = 0; i < createdUsers.length; i++) {
    const user = createdUsers[i];
    const picks = USER_PICKS[i];

    // Pre-calculate picks and total score
    let total = 0;
    const resolvedPicks = picks.map((playerName, slotIdx) => {
      const player = byName.get(playerName);
      if (!player) throw new Error(`Player not found: ${playerName}`);
      const game = gameForTeam(player.team);
      const fs = scoreMap.get(playerName) ?? 0;
      total += fs;
      return { playerName, player, game, slotIdx, fs };
    });

    const [lineup] = await db
      .insert(lineupsTable)
      .values({ userId: user.id, slateId: todaySlate.id, totalScore: total.toFixed(2) })
      .returning();

    await db.insert(lineupPicksTable).values(
      resolvedPicks.map(({ player, game, slotIdx, fs }) => ({
        lineupId: lineup.id,
        playerId: player.id,
        gameId: game.id,
        positionSlot: ["guard", "post", "flex"][slotIdx] ?? "flex",
        fantasyScore: fs.toFixed(2),
      }))
    );

    leaderboardData.push({ userId: user.id, totalScore: total });
  }

  console.log(`   ✅ ${createdUsers.length} lineups with picks`);

  // ── 8. Leaderboard entries (global) ─────────────────────────────────────
  console.log("🏆 Building leaderboard...");
  const sorted = [...leaderboardData].sort((a, b) => b.totalScore - a.totalScore);
  const weekOf = getWeekOf();

  await db.insert(leaderboardEntriesTable).values(
    sorted.map((entry, idx) => ({
      userId: entry.userId,
      scope: "global",
      totalScore: entry.totalScore.toFixed(2),
      rank: idx + 1,
      weekOf,
    }))
  );
  console.log(`   ✅ ${sorted.length} leaderboard entries`);
  sorted.forEach((e, i) => {
    const user = createdUsers.find((u) => u.id === e.userId)!;
    console.log(`      ${i + 1}. ${user.username.padEnd(18)} ${e.totalScore.toFixed(1)} pts`);
  });

  // ── 9. Demo league ──────────────────────────────────────────────────────
  console.log("🏅 Creating demo league...");
  const leagueFounder = createdUsers[0]; // AjaFan_LV
  const [league] = await db
    .insert(leaguesTable)
    .values({
      name: "Court Vision Elite",
      createdBy: leagueFounder.id,
      inviteCode: "CVELITE",
    })
    .returning();

  // Top 5 users join the league
  await db.insert(leagueMembersTable).values(
    createdUsers.slice(0, 5).map((u) => ({ leagueId: league.id, userId: u.id }))
  );

  // League leaderboard entries
  const leagueTop5 = sorted.filter((e) =>
    createdUsers.slice(0, 5).some((u) => u.id === e.userId)
  );
  await db.insert(leaderboardEntriesTable).values(
    leagueTop5.map((entry, idx) => ({
      userId: entry.userId,
      leagueId: league.id,
      scope: String(league.id),
      totalScore: entry.totalScore.toFixed(2),
      rank: idx + 1,
      weekOf,
    }))
  );

  console.log(`   ✅ League "${league.name}" (code: ${league.inviteCode}) with 5 members`);
  console.log("\n🎉 Demo seed complete! The app has a full live-game experience ready.");
  console.log("   • Phone: any fake number → OTP code is 000000");
  console.log(`   • Today's slate: NY Liberty vs LV Aces (LIVE) + IND Fever vs CHI Sky`);
  console.log(`   • ${createdUsers.length} mock users on the leaderboard`);
}

// ────────────────────────────────────────────────
// WNBA 2025 rosters (same as seed.ts)
// ────────────────────────────────────────────────
const wnbaRosters = [
  { name: "Rhyne Howard",          team: "ATL", position: "G" },
  { name: "Allisha Gray",           team: "ATL", position: "G" },
  { name: "Tina Charles",           team: "ATL", position: "F" },
  { name: "Naz Hillmon",            team: "ATL", position: "F" },
  { name: "Cheyenne Parker-Tyus",   team: "ATL", position: "C" },
  { name: "Haley Jones",            team: "ATL", position: "F" },
  { name: "Kristy Wallace",         team: "ATL", position: "G" },
  { name: "Laeticia Amihere",       team: "ATL", position: "F" },
  { name: "Maya Caldwell",          team: "ATL", position: "G" },
  { name: "Nia Coffey",             team: "ATL", position: "F" },
  { name: "Aerial Powers",          team: "ATL", position: "F" },
  { name: "AD Durr",                team: "ATL", position: "G" },
  { name: "Marina Mabrey",          team: "CHI", position: "G" },
  { name: "Chennedy Carter",        team: "CHI", position: "G" },
  { name: "Angel Reese",            team: "CHI", position: "F" },
  { name: "Elizabeth Williams",     team: "CHI", position: "C" },
  { name: "Isabelle Harrison",      team: "CHI", position: "F" },
  { name: "Alanna Smith",           team: "CHI", position: "F" },
  { name: "Rachel Banham",          team: "CHI", position: "G" },
  { name: "Kamilla Cardoso",        team: "CHI", position: "C" },
  { name: "Lindsay Allen",          team: "CHI", position: "G" },
  { name: "Rebekah Gardner",        team: "CHI", position: "G" },
  { name: "Dana Evans",             team: "CHI", position: "G" },
  { name: "Brianna Turner",         team: "CHI", position: "F" },
  { name: "Alyssa Thomas",          team: "CON", position: "F" },
  { name: "DeWanna Bonner",         team: "CON", position: "F" },
  { name: "Tyasha Harris",          team: "CON", position: "G" },
  { name: "DiJonai Carrington",     team: "CON", position: "G" },
  { name: "Olivia Nelson-Ododa",    team: "CON", position: "C" },
  { name: "Tiffany Hayes",          team: "CON", position: "G" },
  { name: "Leila Lacan",            team: "CON", position: "G" },
  { name: "Nia Clouden",            team: "CON", position: "G" },
  { name: "Natisha Hiedeman",       team: "CON", position: "G" },
  { name: "Moriah Jefferson",       team: "CON", position: "G" },
  { name: "Brionna Jones",          team: "CON", position: "F" },
  { name: "Arike Ogunbowale",       team: "DAL", position: "G" },
  { name: "Teaira McCowan",         team: "DAL", position: "C" },
  { name: "Natasha Howard",         team: "DAL", position: "F" },
  { name: "Odyssey Sims",           team: "DAL", position: "G" },
  { name: "Veronica Burton",        team: "DAL", position: "G" },
  { name: "Awak Kuier",             team: "DAL", position: "F" },
  { name: "Monique Billings",       team: "DAL", position: "F" },
  { name: "Kalani Brown",           team: "DAL", position: "C" },
  { name: "Lou Lopez Senechal",     team: "DAL", position: "F" },
  { name: "Maddy Siegrist",         team: "DAL", position: "F" },
  { name: "Crystal Dangerfield",    team: "DAL", position: "G" },
  { name: "Caitlin Clark",          team: "IND", position: "G" },
  { name: "Aliyah Boston",          team: "IND", position: "F" },
  { name: "NaLyssa Smith",          team: "IND", position: "F" },
  { name: "Kelsey Mitchell",        team: "IND", position: "G" },
  { name: "Erica Wheeler",          team: "IND", position: "G" },
  { name: "Lexie Hull",             team: "IND", position: "G" },
  { name: "Sophie Cunningham",      team: "IND", position: "G" },
  { name: "Emma Cannon",            team: "IND", position: "C" },
  { name: "Damiris Dantas",         team: "IND", position: "F" },
  { name: "Katie Lou Samuelson",    team: "IND", position: "G" },
  { name: "Temi Fagbenle",          team: "IND", position: "F" },
  { name: "A'ja Wilson",            team: "LV",  position: "F" },
  { name: "Kelsey Plum",            team: "LV",  position: "G" },
  { name: "Jackie Young",           team: "LV",  position: "G" },
  { name: "Chelsea Gray",           team: "LV",  position: "G" },
  { name: "Alysha Clark",           team: "LV",  position: "G" },
  { name: "Kiah Stokes",            team: "LV",  position: "C" },
  { name: "Sydney Colson",          team: "LV",  position: "G" },
  { name: "Kierstan Bell",          team: "LV",  position: "G" },
  { name: "Iliana Rupert",          team: "LV",  position: "F" },
  { name: "Dearica Hamby",          team: "LA",  position: "F" },
  { name: "Layshia Clarendon",      team: "LA",  position: "G" },
  { name: "Jasmine Thomas",         team: "LA",  position: "G" },
  { name: "Azura Stevens",          team: "LA",  position: "F" },
  { name: "Rickea Jackson",         team: "LA",  position: "F" },
  { name: "Lexie Brown",            team: "LA",  position: "G" },
  { name: "Destinee Walker",        team: "LA",  position: "G" },
  { name: "Olivia Miles",           team: "LA",  position: "G" },
  { name: "Celeste Taylor",         team: "LA",  position: "G" },
  { name: "Napheesa Collier",       team: "MIN", position: "F" },
  { name: "Kayla McBride",          team: "MIN", position: "G" },
  { name: "Courtney Williams",      team: "MIN", position: "G" },
  { name: "Bridget Carleton",       team: "MIN", position: "F" },
  { name: "Dorka Juhász",           team: "MIN", position: "F" },
  { name: "Diamond Miller",         team: "MIN", position: "G" },
  { name: "Natalie Achonwa",        team: "MIN", position: "F" },
  { name: "Alissa Pili",            team: "MIN", position: "F" },
  { name: "Micaela Cocks",          team: "MIN", position: "G" },
  { name: "Cecilia Zandalasini",    team: "MIN", position: "F" },
  { name: "Breanna Stewart",        team: "NY",  position: "F" },
  { name: "Sabrina Ionescu",        team: "NY",  position: "G" },
  { name: "Jonquel Jones",          team: "NY",  position: "F" },
  { name: "Courtney Vandersloot",   team: "NY",  position: "G" },
  { name: "Betnijah Laney",         team: "NY",  position: "G" },
  { name: "Leonie Fiebich",         team: "NY",  position: "G" },
  { name: "Stefanie Dolson",        team: "NY",  position: "C" },
  { name: "Marine Johannes",        team: "NY",  position: "G" },
  { name: "Nyara Sabally",          team: "NY",  position: "F" },
  { name: "Han Xu",                 team: "NY",  position: "C" },
  { name: "Kayla Thornton",         team: "NY",  position: "F" },
  { name: "Diana Taurasi",          team: "PHX", position: "G" },
  { name: "Brittney Griner",        team: "PHX", position: "C" },
  { name: "Kahleah Copper",         team: "PHX", position: "G" },
  { name: "Rebecca Allen",          team: "PHX", position: "F" },
  { name: "Natasha Cloud",          team: "PHX", position: "G" },
  { name: "Kiana Williams",         team: "PHX", position: "G" },
  { name: "Sug Sutton",             team: "PHX", position: "G" },
  { name: "Megan Gustafson",        team: "PHX", position: "F" },
  { name: "Mikiah Herbert Harrigan",team: "PHX", position: "F" },
  { name: "Nneka Ogwumike",         team: "SEA", position: "F" },
  { name: "Jewell Loyd",            team: "SEA", position: "G" },
  { name: "Jordan Horston",         team: "SEA", position: "G" },
  { name: "Gabby Williams",         team: "SEA", position: "F" },
  { name: "Ezi Magbegor",           team: "SEA", position: "C" },
  { name: "Mercedes Russell",       team: "SEA", position: "C" },
  { name: "Stephanie Talbot",       team: "SEA", position: "F" },
  { name: "Sami Whitcomb",          team: "SEA", position: "G" },
  { name: "Skylar Diggins-Smith",   team: "SEA", position: "G" },
  { name: "Elena Delle Donne",      team: "WAS", position: "F" },
  { name: "Ariel Atkins",           team: "WAS", position: "G" },
  { name: "Shakira Austin",         team: "WAS", position: "C" },
  { name: "Myisha Hines-Allen",     team: "WAS", position: "F" },
  { name: "Karlie Samuelson",       team: "WAS", position: "G" },
  { name: "Tianna Hawkins",         team: "WAS", position: "F" },
  { name: "Shatori Walker-Kimbrough",team:"WAS", position: "G" },
  { name: "Kia Nurse",              team: "WAS", position: "G" },
  { name: "Lili Thompson",          team: "WAS", position: "G" },
];

demoSeed().catch((err) => {
  console.error("Demo seed failed:", err);
  process.exit(1);
});
