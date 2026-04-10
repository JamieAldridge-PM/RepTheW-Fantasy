export interface StatInput {
  pts: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  oreb?: number;
  fga?: number;
  fta?: number;
  q1Pts?: number;
  q2Pts?: number;
  q3Pts?: number;
  q4Pts?: number;
  clutchPts?: number;
  clutchReb?: number;
  clutchAst?: number;
  clutchStl?: number;
  clutchBlk?: number;
  clutchTov?: number;
}

export interface ScoringEvent {
  category: "base" | "hustle" | "clutch" | "milestone" | "penalty";
  eventType: string;
  points: number;
  description: string;
}

export interface ScoreStatLineResult {
  events: ScoringEvent[];
  fantasyScore: number;
}

export function scoreStatLine(stats: StatInput): ScoreStatLineResult {
  const {
    pts,
    reb,
    ast,
    stl,
    blk,
    tov,
    oreb = 0,
    fga = 0,
    fta = 0,
    q1Pts = 0,
    q2Pts = 0,
    q3Pts = 0,
    q4Pts = 0,
    clutchPts = 0,
    clutchReb = 0,
    clutchAst = 0,
    clutchStl = 0,
    clutchBlk = 0,
    clutchTov = 0,
  } = stats;

  const events: ScoringEvent[] = [];

  // --- Base stats: non-clutch portion scored at normal rates ---
  const regularPts = pts - clutchPts;
  const regularReb = reb - clutchReb;
  const regularAst = ast - clutchAst;
  const regularStl = stl - clutchStl;
  const regularBlk = blk - clutchBlk;
  const regularTov = tov - clutchTov;

  if (regularPts !== 0) {
    const score = regularPts * 1.0;
    events.push({
      category: "base",
      eventType: "point",
      points: score,
      description: `${regularPts} pts × 1.0 = ${score.toFixed(2)}`,
    });
  }

  if (regularReb !== 0) {
    const score = regularReb * 1.2;
    events.push({
      category: "base",
      eventType: "rebound",
      points: score,
      description: `${regularReb} reb × 1.2 = ${score.toFixed(2)}`,
    });
  }

  if (regularAst !== 0) {
    const score = regularAst * 1.5;
    events.push({
      category: "base",
      eventType: "assist",
      points: score,
      description: `${regularAst} ast × 1.5 = ${score.toFixed(2)}`,
    });
  }

  if (regularStl !== 0) {
    const score = regularStl * 2.0;
    events.push({
      category: "base",
      eventType: "steal",
      points: score,
      description: `${regularStl} stl × 2.0 = ${score.toFixed(2)}`,
    });
  }

  if (regularBlk !== 0) {
    const score = regularBlk * 2.0;
    events.push({
      category: "base",
      eventType: "block",
      points: score,
      description: `${regularBlk} blk × 2.0 = ${score.toFixed(2)}`,
    });
  }

  if (regularTov !== 0) {
    const score = regularTov * -1.0;
    events.push({
      category: "penalty",
      eventType: "turnover",
      points: score,
      description: `${regularTov} tov × -1.0 = ${score.toFixed(2)}`,
    });
  }

  // --- Clutch stats: scored at 1.5× rate ---
  // We score clutch stats at full 1.5× directly (base + 0.5 bonus)
  const hasClutch =
    clutchPts > 0 ||
    clutchReb > 0 ||
    clutchAst > 0 ||
    clutchStl > 0 ||
    clutchBlk > 0 ||
    clutchTov !== 0;

  if (hasClutch) {
    // Clutch base (these would have been regular if not clutch)
    const clutchBase =
      clutchPts * 1.0 +
      clutchReb * 1.2 +
      clutchAst * 1.5 +
      clutchStl * 2.0 +
      clutchBlk * 2.0 +
      clutchTov * -1.0;

    if (clutchBase !== 0) {
      events.push({
        category: "base",
        eventType: "clutch_base",
        points: clutchBase,
        description: `Clutch stats base: ${clutchPts}pts/${clutchReb}reb/${clutchAst}ast/${clutchStl}stl/${clutchBlk}blk/${clutchTov}tov = ${clutchBase.toFixed(2)}`,
      });
    }

    // Clutch 0.5× bonus on top
    const clutchBonus = clutchBase * 0.5;
    if (clutchBonus !== 0) {
      events.push({
        category: "clutch",
        eventType: "clutch_multiplier",
        points: clutchBonus,
        description: `Clutch 1.5× multiplier bonus (+0.5×) on ${clutchBase.toFixed(2)} = ${clutchBonus >= 0 ? "+" : ""}${clutchBonus.toFixed(2)}`,
      });
    }
  }

  // --- Hustle bonuses ---

  // Offensive rebound bonus (+1.5 per oreb, additive with base reb already counted)
  if (oreb > 0) {
    const score = oreb * 1.5;
    events.push({
      category: "hustle",
      eventType: "oreb_bonus",
      points: score,
      description: `${oreb} oreb × 1.5 hustle bonus = ${score.toFixed(2)}`,
    });
  }

  // Assist-to-zero-turnover bonus (+2.0 if ≥3 ast and 0 tov)
  if (ast >= 3 && tov === 0) {
    events.push({
      category: "hustle",
      eventType: "assist_to_zero_to_bonus",
      points: 2.0,
      description: `${ast} ast with 0 tov = +2.00`,
    });
  }

  // Big quarter bonus (+2.0 if 10+ pts in any single quarter — one bonus total)
  const quarterPts = [q1Pts, q2Pts, q3Pts, q4Pts];
  const quarterLabels = ["Q1", "Q2", "Q3", "Q4"];
  const bigQuarterIdx = quarterPts.findIndex((q) => q >= 10);
  if (bigQuarterIdx !== -1) {
    events.push({
      category: "hustle",
      eventType: "big_quarter",
      points: 2.0,
      description: `${quarterLabels[bigQuarterIdx]}: ${quarterPts[bigQuarterIdx]} pts (big quarter bonus) = +2.00`,
    });
  }

  // Usage floor bonus (+2.0 if 15+ FGA or 10+ FTA)
  if (fga >= 15 || fta >= 10) {
    events.push({
      category: "hustle",
      eventType: "usage_floor",
      points: 2.0,
      description: `Usage floor bonus (${fga} FGA, ${fta} FTA) = +2.00`,
    });
  }

  // --- Milestone: double-double ---
  // Standard +3.0, upgraded to +4.0 if second stat is rebounds
  const doubleCats = [
    { label: "pts", value: pts },
    { label: "reb", value: reb },
    { label: "ast", value: ast },
  ].filter((c) => c.value >= 10);

  if (doubleCats.length >= 2) {
    const secondCat = doubleCats[1].label;
    const ddPoints = secondCat === "reb" ? 4.0 : 3.0;
    events.push({
      category: "milestone",
      eventType: "double_double",
      points: ddPoints,
      description: `Double-double (${doubleCats.map((c) => `${c.value} ${c.label}`).join(", ")}) = +${ddPoints.toFixed(2)}`,
    });
  }

  const fantasyScore =
    Math.round(events.reduce((sum, e) => sum + e.points, 0) * 100) / 100;

  return { events, fantasyScore };
}

export function computeFantasyScore(stats: StatInput): number {
  return scoreStatLine(stats).fantasyScore;
}
