import { db } from "@workspace/db";
import {
  playersTable,
  gamesTable,
  slatesTable,
  lineupPicksTable,
  lineupsTable,
  playerStatLinesTable,
} from "@workspace/db";

// WNBA 2025 Teams and Rosters (representative players)
const wnbaRosters: { name: string; team: string; position: string }[] = [
  // Atlanta Dream
  { name: "Rhyne Howard", team: "ATL", position: "G" },
  { name: "Allisha Gray", team: "ATL", position: "G" },
  { name: "Tina Charles", team: "ATL", position: "F" },
  { name: "Naz Hillmon", team: "ATL", position: "F" },
  { name: "Cheyenne Parker-Tyus", team: "ATL", position: "C" },
  { name: "Haley Jones", team: "ATL", position: "F" },
  { name: "Kristy Wallace", team: "ATL", position: "G" },
  { name: "Laeticia Amihere", team: "ATL", position: "F" },
  { name: "Maya Caldwell", team: "ATL", position: "G" },
  { name: "Nia Coffey", team: "ATL", position: "F" },
  { name: "Aerial Powers", team: "ATL", position: "F" },
  { name: "AD Durr", team: "ATL", position: "G" },

  // Chicago Sky
  { name: "Marina Mabrey", team: "CHI", position: "G" },
  { name: "Chennedy Carter", team: "CHI", position: "G" },
  { name: "Angel Reese", team: "CHI", position: "F" },
  { name: "Elizabeth Williams", team: "CHI", position: "C" },
  { name: "Isabelle Harrison", team: "CHI", position: "F" },
  { name: "Alanna Smith", team: "CHI", position: "F" },
  { name: "Rachel Banham", team: "CHI", position: "G" },
  { name: "Kamilla Cardoso", team: "CHI", position: "C" },
  { name: "Lindsay Allen", team: "CHI", position: "G" },
  { name: "Rebekah Gardner", team: "CHI", position: "G" },
  { name: "Dana Evans", team: "CHI", position: "G" },
  { name: "Brianna Turner", team: "CHI", position: "F" },

  // Connecticut Sun
  { name: "Alyssa Thomas", team: "CON", position: "F" },
  { name: "DeWanna Bonner", team: "CON", position: "F" },
  { name: "Tyasha Harris", team: "CON", position: "G" },
  { name: "DiJonai Carrington", team: "CON", position: "G" },
  { name: "Olivia Nelson-Ododa", team: "CON", position: "C" },
  { name: "Tiffany Hayes", team: "CON", position: "G" },
  { name: "Leila Lacan", team: "CON", position: "G" },
  { name: "Nia Clouden", team: "CON", position: "G" },
  { name: "Natisha Hiedeman", team: "CON", position: "G" },
  { name: "Moriah Jefferson", team: "CON", position: "G" },
  { name: "Rachel Saigon", team: "CON", position: "F" },
  { name: "Brionna Jones", team: "CON", position: "F" },

  // Dallas Wings
  { name: "Arike Ogunbowale", team: "DAL", position: "G" },
  { name: "Teaira McCowan", team: "DAL", position: "C" },
  { name: "Natasha Howard", team: "DAL", position: "F" },
  { name: "Odyssey Sims", team: "DAL", position: "G" },
  { name: "Veronica Burton", team: "DAL", position: "G" },
  { name: "Awak Kuier", team: "DAL", position: "F" },
  { name: "Monique Billings", team: "DAL", position: "F" },
  { name: "Kalani Brown", team: "DAL", position: "C" },
  { name: "Lou Lopez Senechal", team: "DAL", position: "F" },
  { name: "Maddy Siegrist", team: "DAL", position: "F" },
  { name: "Crystal Dangerfield", team: "DAL", position: "G" },
  { name: "Sevgi Uzun", team: "DAL", position: "G" },

  // Indiana Fever
  { name: "Caitlin Clark", team: "IND", position: "G" },
  { name: "Aliyah Boston", team: "IND", position: "F" },
  { name: "NaLyssa Smith", team: "IND", position: "F" },
  { name: "Kelsey Mitchell", team: "IND", position: "G" },
  { name: "Erica Wheeler", team: "IND", position: "G" },
  { name: "Lexie Hull", team: "IND", position: "G" },
  { name: "Sophie Cunningham", team: "IND", position: "G" },
  { name: "Emma Cannon", team: "IND", position: "C" },
  { name: "Damiris Dantas", team: "IND", position: "F" },
  { name: "Katie Lou Samuelson", team: "IND", position: "G" },
  { name: "Kristine Anigwe", team: "IND", position: "F" },
  { name: "Temi Fagbenle", team: "IND", position: "F" },

  // Las Vegas Aces
  { name: "A'ja Wilson", team: "LV", position: "F" },
  { name: "Kelsey Plum", team: "LV", position: "G" },
  { name: "Jackie Young", team: "LV", position: "G" },
  { name: "Chelsea Gray", team: "LV", position: "G" },
  { name: "Candace Parker", team: "LV", position: "F" },
  { name: "Alysha Clark", team: "LV", position: "G" },
  { name: "Kiah Stokes", team: "LV", position: "C" },
  { name: "Hamchetou Maiga", team: "LV", position: "F" },
  { name: "Sydney Colson", team: "LV", position: "G" },
  { name: "Li Yueru", team: "LV", position: "C" },
  { name: "Kierstan Bell", team: "LV", position: "G" },
  { name: "Iliana Rupert", team: "LV", position: "F" },

  // Los Angeles Sparks
  { name: "Dearica Hamby", team: "LA", position: "F" },
  { name: "Nneka Ogwumike", team: "LA", position: "F" },
  { name: "Layshia Clarendon", team: "LA", position: "G" },
  { name: "Jasmine Thomas", team: "LA", position: "G" },
  { name: "Azura Stevens", team: "LA", position: "F" },
  { name: "Rickea Jackson", team: "LA", position: "F" },
  { name: "Lexie Brown", team: "LA", position: "G" },
  { name: "Li Meng", team: "LA", position: "G" },
  { name: "Destinee Walker", team: "LA", position: "G" },
  { name: "Olivia Miles", team: "LA", position: "G" },
  { name: "Celeste Taylor", team: "LA", position: "G" },
  { name: "Tiffany Hayes", team: "LA", position: "G" },

  // Minnesota Lynx
  { name: "Napheesa Collier", team: "MIN", position: "F" },
  { name: "Kayla McBride", team: "MIN", position: "G" },
  { name: "Courtney Williams", team: "MIN", position: "G" },
  { name: "Alanna Smith", team: "MIN", position: "F" },
  { name: "Bridget Carleton", team: "MIN", position: "F" },
  { name: "Dorka Juhász", team: "MIN", position: "F" },
  { name: "Diamond Miller", team: "MIN", position: "G" },
  { name: "Rachel Banham", team: "MIN", position: "G" },
  { name: "Natalie Achonwa", team: "MIN", position: "F" },
  { name: "Alissa Pili", team: "MIN", position: "F" },
  { name: "Micaela Cocks", team: "MIN", position: "G" },
  { name: "Cecilia Zandalasini", team: "MIN", position: "F" },

  // New York Liberty
  { name: "Breanna Stewart", team: "NY", position: "F" },
  { name: "Sabrina Ionescu", team: "NY", position: "G" },
  { name: "Jonquel Jones", team: "NY", position: "F" },
  { name: "Courtney Vandersloot", team: "NY", position: "G" },
  { name: "Betnijah Laney", team: "NY", position: "G" },
  { name: "Leonie Fiebich", team: "NY", position: "G" },
  { name: "Stefanie Dolson", team: "NY", position: "C" },
  { name: "Marine Johannes", team: "NY", position: "G" },
  { name: "Nyara Sabally", team: "NY", position: "F" },
  { name: "Rebekah Gardner", team: "NY", position: "G" },
  { name: "Han Xu", team: "NY", position: "C" },
  { name: "Kayla Thornton", team: "NY", position: "F" },

  // Phoenix Mercury
  { name: "Diana Taurasi", team: "PHX", position: "G" },
  { name: "Brittney Griner", team: "PHX", position: "C" },
  { name: "Kahleah Copper", team: "PHX", position: "G" },
  { name: "Sophie Cunningham", team: "PHX", position: "G" },
  { name: "Rebecca Allen", team: "PHX", position: "F" },
  { name: "Natasha Cloud", team: "PHX", position: "G" },
  { name: "Kiana Williams", team: "PHX", position: "G" },
  { name: "Sug Sutton", team: "PHX", position: "G" },
  { name: "Megan Gustafson", team: "PHX", position: "F" },
  { name: "Mikiah Herbert Harrigan", team: "PHX", position: "F" },
  { name: "Shey Peddy", team: "PHX", position: "G" },
  { name: "Celeste Taylor", team: "PHX", position: "G" },

  // Seattle Storm
  { name: "Nneka Ogwumike", team: "SEA", position: "F" },
  { name: "Jewell Loyd", team: "SEA", position: "G" },
  { name: "Jordan Horston", team: "SEA", position: "G" },
  { name: "Gabby Williams", team: "SEA", position: "F" },
  { name: "Ezi Magbegor", team: "SEA", position: "C" },
  { name: "Mercedes Russell", team: "SEA", position: "C" },
  { name: "Stephanie Talbot", team: "SEA", position: "F" },
  { name: "Kiana Williams", team: "SEA", position: "G" },
  { name: "Sami Whitcomb", team: "SEA", position: "G" },
  { name: "Krystal Thomas", team: "SEA", position: "C" },
  { name: "Bec Allen", team: "SEA", position: "F" },
  { name: "Skylar Diggins-Smith", team: "SEA", position: "G" },

  // Washington Mystics
  { name: "Elena Delle Donne", team: "WAS", position: "F" },
  { name: "Ariel Atkins", team: "WAS", position: "G" },
  { name: "Shakira Austin", team: "WAS", position: "C" },
  { name: "Natasha Cloud", team: "WAS", position: "G" },
  { name: "Myisha Hines-Allen", team: "WAS", position: "F" },
  { name: "Stefanie Dolson", team: "WAS", position: "C" },
  { name: "Karlie Samuelson", team: "WAS", position: "G" },
  { name: "Tianna Hawkins", team: "WAS", position: "F" },
  { name: "Shatori Walker-Kimbrough", team: "WAS", position: "G" },
  { name: "Kia Nurse", team: "WAS", position: "G" },
  { name: "Lili Thompson", team: "WAS", position: "G" },
  { name: "Alysha Clark", team: "WAS", position: "G" },
];

async function seed() {
  console.log("🌱 Seeding WNBA database...");

  // Truncate in FK-safe order (dependents first)
  console.log("Clearing existing data in FK-safe order...");
  await db.delete(lineupPicksTable);
  await db.delete(playerStatLinesTable);
  await db.delete(lineupsTable);
  await db.delete(slatesTable);
  await db.delete(gamesTable);
  await db.delete(playersTable);

  // Insert players
  console.log(`Inserting ${wnbaRosters.length} players...`);
  const players = await db.insert(playersTable).values(wnbaRosters).returning();
  console.log(`✅ Inserted ${players.length} players`);

  // Create sample games for today and tomorrow
  const now = new Date();
  const today = now.toISOString().split("T")[0];
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000)
    .toISOString()
    .split("T")[0];

  // Sample games
  const tipOffToday = new Date(now);
  tipOffToday.setHours(19, 0, 0, 0); // 7pm today

  const tipOffTomorrow1 = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  tipOffTomorrow1.setHours(19, 0, 0, 0); // 7pm tomorrow

  const tipOffTomorrow2 = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  tipOffTomorrow2.setHours(21, 0, 0, 0); // 9pm tomorrow

  const todayGames = await db
    .insert(gamesTable)
    .values([
      {
        homeTeam: "NY",
        awayTeam: "LV",
        tipOffAt: tipOffToday,
        status: "scheduled",
      },
      {
        homeTeam: "IND",
        awayTeam: "CHI",
        tipOffAt: new Date(tipOffToday.getTime() + 2 * 60 * 60 * 1000),
        status: "scheduled",
      },
    ])
    .returning();

  console.log(`✅ Created ${todayGames.length} games for today`);

  const tomorrowGames = await db
    .insert(gamesTable)
    .values([
      {
        homeTeam: "SEA",
        awayTeam: "MIN",
        tipOffAt: tipOffTomorrow1,
        status: "scheduled",
      },
      {
        homeTeam: "PHX",
        awayTeam: "LA",
        tipOffAt: tipOffTomorrow2,
        status: "scheduled",
      },
    ])
    .returning();

  console.log(`✅ Created ${tomorrowGames.length} games for tomorrow`);

  // Create slates
  const todaySlate = await db
    .insert(slatesTable)
    .values({
      gameDate: today,
      gameIds: todayGames.map((g) => g.id),
    })
    .returning();

  const tomorrowSlate = await db
    .insert(slatesTable)
    .values({
      gameDate: tomorrow,
      gameIds: tomorrowGames.map((g) => g.id),
    })
    .returning();

  console.log(`✅ Created slates for ${today} and ${tomorrow}`);
  console.log("🎉 Seed complete!");
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
