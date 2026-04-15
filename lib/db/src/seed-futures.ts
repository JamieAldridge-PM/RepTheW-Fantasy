/**
 * Seed script for the Futures feature.
 *
 * Run with:
 *   pnpm tsx lib/db/src/seed-futures.ts
 *
 * Set FUTURES_SEASON env var to override the season year (default: current year).
 *
 * ADMIN CURL EXAMPLES:
 *
 * # Insert an odds snapshot for candidate id=1:
 * curl -X POST http://localhost:8080/api/admin/futures/snapshot \
 *   -H "Content-Type: application/json" \
 *   -H "x-admin-secret: YOUR_ADMIN_SECRET" \
 *   -d '{"candidate_id": 1, "implied_probability": 35}'
 */

import { db } from "./index";
import {
  futuresMarketsTable,
  futuresCandidatesTable,
  futuresOddsSnapshotsTable,
} from "./schema/index";

const SEASON = parseInt(process.env.FUTURES_SEASON ?? String(new Date().getFullYear()));

const MARKETS = [
  {
    category: "Championship",
    title: `${SEASON} WNBA Champion`,
    description: `Which team will win the ${SEASON} WNBA Championship?`,
    candidates: [
      { name: "Las Vegas Aces", team: "Las Vegas Aces", position: null, openingProb: 28 },
      { name: "New York Liberty", team: "New York Liberty", position: null, openingProb: 22 },
      { name: "Seattle Storm", team: "Seattle Storm", position: null, openingProb: 16 },
      { name: "Connecticut Sun", team: "Connecticut Sun", position: null, openingProb: 12 },
      { name: "Minnesota Lynx", team: "Minnesota Lynx", position: null, openingProb: 10 },
      { name: "Chicago Sky", team: "Chicago Sky", position: null, openingProb: 7 },
      { name: "Indiana Fever", team: "Indiana Fever", position: null, openingProb: 5 },
    ],
  },
  {
    category: "Record",
    title: "Best Regular Season Record",
    description: `Which team will finish with the best record in the ${SEASON} regular season?`,
    candidates: [
      { name: "Las Vegas Aces", team: "Las Vegas Aces", position: null, openingProb: 30 },
      { name: "New York Liberty", team: "New York Liberty", position: null, openingProb: 25 },
      { name: "Seattle Storm", team: "Seattle Storm", position: null, openingProb: 18 },
      { name: "Connecticut Sun", team: "Connecticut Sun", position: null, openingProb: 14 },
      { name: "Minnesota Lynx", team: "Minnesota Lynx", position: null, openingProb: 13 },
    ],
  },
  {
    category: "Record",
    title: "Worst Regular Season Record",
    description: `Which team will finish with the worst record in the ${SEASON} regular season?`,
    candidates: [
      { name: "Dallas Wings", team: "Dallas Wings", position: null, openingProb: 28 },
      { name: "Washington Mystics", team: "Washington Mystics", position: null, openingProb: 22 },
      { name: "Atlanta Dream", team: "Atlanta Dream", position: null, openingProb: 18 },
      { name: "Los Angeles Sparks", team: "Los Angeles Sparks", position: null, openingProb: 16 },
      { name: "Phoenix Mercury", team: "Phoenix Mercury", position: null, openingProb: 16 },
    ],
  },
  {
    category: "MVP",
    title: `${SEASON} WNBA MVP`,
    description: `Who will win the ${SEASON} WNBA Most Valuable Player award?`,
    candidates: [
      { name: "A'ja Wilson", team: "Las Vegas Aces", position: "F", openingProb: 35 },
      { name: "Breanna Stewart", team: "New York Liberty", position: "F", openingProb: 22 },
      { name: "Sabrina Ionescu", team: "New York Liberty", position: "G", openingProb: 15 },
      { name: "Kelsey Plum", team: "Las Vegas Aces", position: "G", openingProb: 12 },
      { name: "Caitlin Clark", team: "Indiana Fever", position: "G", openingProb: 10 },
      { name: "Arike Ogunbowale", team: "Dallas Wings", position: "G", openingProb: 6 },
    ],
  },
  {
    category: "ROTY",
    title: `${SEASON} Rookie of the Year`,
    description: `Who will win the ${SEASON} WNBA Rookie of the Year award?`,
    candidates: [
      { name: "Caitlin Clark", team: "Indiana Fever", position: "G", openingProb: 45 },
      { name: "Angel Reese", team: "Chicago Sky", position: "F", openingProb: 30 },
      { name: "Cameron Brink", team: "Los Angeles Sparks", position: "F", openingProb: 15 },
      { name: "Kate Martin", team: "Las Vegas Aces", position: "G", openingProb: 10 },
    ],
  },
  {
    category: "Comeback",
    title: `${SEASON} Comeback Player of the Year`,
    description: `Who will win the ${SEASON} WNBA Comeback Player of the Year award?`,
    candidates: [
      { name: "Brittney Griner", team: "Phoenix Mercury", position: "C", openingProb: 35 },
      { name: "Elena Delle Donne", team: "Washington Mystics", position: "F", openingProb: 28 },
      { name: "Sylvia Fowles", team: "Minnesota Lynx", position: "C", openingProb: 20 },
      { name: "Sue Bird", team: "Seattle Storm", position: "G", openingProb: 17 },
    ],
  },
];

async function seedFutures() {
  console.log(`Seeding futures markets for season ${SEASON}...`);

  for (const market of MARKETS) {
    const [insertedMarket] = await db
      .insert(futuresMarketsTable)
      .values({
        season: SEASON,
        category: market.category,
        title: market.title,
        description: market.description,
        isActive: true,
        isResolved: false,
      })
      .returning();

    console.log(`Created market: ${insertedMarket.title} (id=${insertedMarket.id})`);

    for (const candidate of market.candidates) {
      const [insertedCandidate] = await db
        .insert(futuresCandidatesTable)
        .values({
          marketId: insertedMarket.id,
          name: candidate.name,
          team: candidate.team,
          position: candidate.position,
          isActive: true,
        })
        .returning();

      await db.insert(futuresOddsSnapshotsTable).values({
        candidateId: insertedCandidate.id,
        impliedProbability: String(candidate.openingProb),
      });

      console.log(`  Candidate: ${insertedCandidate.name} (id=${insertedCandidate.id}) @ ${candidate.openingProb}%`);
    }
  }

  console.log("Done seeding futures!");
  process.exit(0);
}

seedFutures().catch((err) => {
  console.error("Seed error:", err);
  process.exit(1);
});
