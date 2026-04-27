import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { playersTable, gamesTable, playerTierAssignmentsTable } from "@workspace/db";
import { eq, and, lte, or, isNull } from "drizzle-orm";
import { searchWnbaPlayerByName, fetchWnbaCareerAverages } from "../lib/balldontlie";

const router: IRouter = Router();

router.get("/players", async (req, res): Promise<void> => {
  try {
    const { position, team, teams, gameId } = req.query;

    let allowedTeams: Set<string> | null = null;

    if (teams && typeof teams === "string") {
      allowedTeams = new Set(teams.split(",").map((t) => t.trim()).filter(Boolean));
    } else if (gameId) {
      const gid = parseInt(gameId as string);
      if (isNaN(gid)) {
        res.status(400).json({ error: "gameId must be a number" });
        return;
      }
      const games = await db
        .select()
        .from(gamesTable)
        .where(eq(gamesTable.id, gid));
      if (games.length > 0) {
        allowedTeams = new Set([games[0].homeTeam, games[0].awayTeam]);
      }
    }

    const today = new Date().toISOString().split("T")[0]!;

    // Join with current tier assignments
    const rows = await db
      .select({
        id: playersTable.id,
        name: playersTable.name,
        team: playersTable.team,
        position: playersTable.position,
        isActive: playersTable.isActive,
        tier: playerTierAssignmentsTable.tier,
      })
      .from(playersTable)
      .leftJoin(
        playerTierAssignmentsTable,
        and(
          eq(playerTierAssignmentsTable.playerId, playersTable.id),
          lte(playerTierAssignmentsTable.validFrom, today),
          or(
            isNull(playerTierAssignmentsTable.validTo),
            lte(today, playerTierAssignmentsTable.validTo!)
          )
        )
      )
      .where(eq(playersTable.isActive, true));

    let filtered = rows;
    if (allowedTeams !== null) {
      filtered = filtered.filter((p) => allowedTeams!.has(p.team));
    }
    if (position && typeof position === "string") {
      filtered = filtered.filter((p) => p.position === position);
    }
    if (team && typeof team === "string") {
      filtered = filtered.filter((p) => p.team === team);
    }

    const sorted = filtered.sort((a, b) => {
      const order = ["G", "F", "C"];
      return order.indexOf(a.position) - order.indexOf(b.position);
    });

    res.json(sorted);
  } catch (err) {
    req.log.error({ err }, "Failed to get players");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/players/:playerId", async (req, res): Promise<void> => {
  try {
    const playerId = parseInt(req.params.playerId);
    if (isNaN(playerId)) {
      res.status(400).json({ error: "Invalid player ID" });
      return;
    }

    const today = new Date().toISOString().split("T")[0]!;

    const rows = await db
      .select({
        id: playersTable.id,
        name: playersTable.name,
        team: playersTable.team,
        position: playersTable.position,
        isActive: playersTable.isActive,
        tier: playerTierAssignmentsTable.tier,
      })
      .from(playersTable)
      .leftJoin(
        playerTierAssignmentsTable,
        and(
          eq(playerTierAssignmentsTable.playerId, playersTable.id),
          lte(playerTierAssignmentsTable.validFrom, today),
          or(
            isNull(playerTierAssignmentsTable.validTo),
            lte(today, playerTierAssignmentsTable.validTo!)
          )
        )
      )
      .where(eq(playersTable.id, playerId));

    if (rows.length === 0) {
      res.status(404).json({ error: "Player not found" });
      return;
    }

    res.json(rows[0]);
  } catch (err) {
    req.log.error({ err }, "Failed to get player");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/players", async (req, res): Promise<void> => {
  try {
    const { name, team, position } = req.body;

    if (!name || !team || !position) {
      res.status(400).json({ error: "name, team, and position are required" });
      return;
    }

    if (!["G", "F", "C"].includes(position)) {
      res.status(400).json({ error: "position must be G, F, or C" });
      return;
    }

    const players = await db
      .insert(playersTable)
      .values({ name, team, position, isActive: true })
      .returning();

    res.status(201).json({ ...players[0], tier: null });
  } catch (err) {
    req.log.error({ err }, "Failed to create player");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.put("/players/:playerId", async (req, res): Promise<void> => {
  try {
    const playerId = parseInt(req.params.playerId);
    if (isNaN(playerId)) {
      res.status(400).json({ error: "Invalid player ID" });
      return;
    }

    const { name, team, position, isActive } = req.body;
    const updates: Partial<{ name: string; team: string; position: string; isActive: boolean }> = {};

    if (name !== undefined) updates.name = name;
    if (team !== undefined) updates.team = team;
    if (position !== undefined) {
      if (!["G", "F", "C"].includes(position)) {
        res.status(400).json({ error: "position must be G, F, or C" });
        return;
      }
      updates.position = position;
    }
    if (isActive !== undefined) updates.isActive = isActive;

    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: "No fields to update" });
      return;
    }

    const updated = await db
      .update(playersTable)
      .set(updates)
      .where(eq(playersTable.id, playerId))
      .returning();

    if (updated.length === 0) {
      res.status(404).json({ error: "Player not found" });
      return;
    }

    res.json({ ...updated[0], tier: null });
  } catch (err) {
    req.log.error({ err }, "Failed to update player");
    res.status(500).json({ error: "Internal server error" });
  }
});

const CAREER_SEASONS = [2018, 2019, 2020, 2021, 2022, 2023, 2024];

router.get("/players/:playerId/career-stats", async (req, res): Promise<void> => {
  try {
    const playerId = parseInt(req.params.playerId);
    if (isNaN(playerId)) {
      res.status(400).json({ error: "Invalid player ID" });
      return;
    }

    const players = await db
      .select()
      .from(playersTable)
      .where(eq(playersTable.id, playerId));

    if (players.length === 0) {
      res.status(404).json({ error: "Player not found" });
      return;
    }

    const player = players[0]!;

    let bdlPlayerId: number | null = null;
    try {
      bdlPlayerId = await searchWnbaPlayerByName(player.name);
    } catch {
      res.json([]);
      return;
    }

    if (!bdlPlayerId) {
      res.json([]);
      return;
    }

    const careerStats = await fetchWnbaCareerAverages(bdlPlayerId, CAREER_SEASONS);
    res.json(careerStats);
  } catch (err) {
    req.log.error({ err }, "Failed to get player career stats");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.delete("/players/:playerId", async (req, res): Promise<void> => {
  try {
    const playerId = parseInt(req.params.playerId);
    if (isNaN(playerId)) {
      res.status(400).json({ error: "Invalid player ID" });
      return;
    }

    const deleted = await db
      .delete(playersTable)
      .where(eq(playersTable.id, playerId))
      .returning();

    if (deleted.length === 0) {
      res.status(404).json({ error: "Player not found" });
      return;
    }

    res.status(204).send();
  } catch (err) {
    req.log.error({ err }, "Failed to delete player");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
