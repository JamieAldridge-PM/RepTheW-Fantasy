import React, { useState } from "react";
import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { motion, AnimatePresence } from "framer-motion";
import { Terminal, Shield, Search, RotateCcw, Activity, CheckCircle2, XCircle, AlertCircle, ChevronRight, ChevronLeft, Database, Trash2, Lock, Play } from "lucide-react";
import NotFound from "@/pages/not-found";

const queryClient = new QueryClient();

type ViewState = "login" | "selectGame" | "buildLineup" | "simulation" | "results";

type Game = {
  bdlGameId: number;
  status: string;
  homeTeam: { abbreviation: string; fullName: string } | null;
  visitorTeam: { abbreviation: string; fullName: string } | null;
  homeTeamScore: number;
  visitorTeamScore: number;
  date: string;
};

type PlayerStats = {
  pts: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  oreb: number;
  fga: number;
  fta: number;
};

type Player = {
  bdlPlayerId: number;
  name: string;
  team: string;
  stats: PlayerStats;
};

type LineupSlot = {
  role: "guard" | "forward" | "wildcard";
  player: Player | null;
};

type ScoringEvent = {
  category: string;
  eventType: string;
  points: number;
  description: string;
};

type QuarterData = {
  quarterLabel: string;
  stats: Record<string, number>;
  cumulativeStats: Record<string, number>;
  fantasyScore: number;
  cumulativeFantasyScore: number;
};

type SimPlayerResult = {
  bdlPlayerId: number;
  role: string;
  name: string;
  team: string;
  quarters: QuarterData[];
  finalStats: PlayerStats;
  finalFantasyScore: number;
  scoringEvents: ScoringEvent[];
};

type SimResult = {
  bdlGameId: number;
  totalLineupScore: number;
  winThreshold: number;
  outcome: "WIN" | "LOSS";
  players: SimPlayerResult[];
};

function AdminSimulator() {
  const [view, setView] = useState<ViewState>("login");
  const [adminSecret, setAdminSecret] = useState(sessionStorage.getItem("admin_secret") || "");
  const [error, setError] = useState<string | null>(null);

  const [selectedDate, setSelectedDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toISOString().split("T")[0];
  });
  const [games, setGames] = useState<Game[]>([]);
  const [isLoadingGames, setIsLoadingGames] = useState(false);
  const [selectedGame, setSelectedGame] = useState<Game | null>(null);

  const [rosterData, setRosterData] = useState<{ data: Player[]; byTeam: Record<string, Player[]> } | null>(null);
  const [isLoadingRoster, setIsLoadingRoster] = useState(false);
  const [lineup, setLineup] = useState<LineupSlot[]>([
    { role: "guard", player: null },
    { role: "forward", player: null },
    { role: "wildcard", player: null },
  ]);

  const [activeSlotIndex, setActiveSlotIndex] = useState<number | null>(null);

  const [isSimulating, setIsSimulating] = useState(false);
  const [simResult, setSimResult] = useState<SimResult | null>(null);
  const [currentQuarter, setCurrentQuarter] = useState(0);

  const [seedGameState, setSeedGameState] = useState<"scheduled" | "live" | "final">("final");
  const [seedStatus, setSeedStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [seedMessage, setSeedMessage] = useState<string | null>(null);
  const [clearStatus, setClearStatus] = useState<"idle" | "loading" | "success" | "error">("idle");

  const [slateJobId, setSlateJobId] = useState("");
  const [fetchSlateStatus, setFetchSlateStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [lockStatus, setLockStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [resolveStatus, setResolveStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [slateJobMessage, setSlateJobMessage] = useState<string | null>(null);
  const [lockSlateId, setLockSlateId] = useState("");
  const [lockMessage, setLockMessage] = useState<string | null>(null);
  const [lockResult, setLockResult] = useState<Record<string, unknown> | null>(null);
  const [resolveMessage, setResolveMessage] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await fetch("/api/admin/ingestion-status", {
        headers: { "x-admin-secret": adminSecret },
      });
      if (res.ok) {
        sessionStorage.setItem("admin_secret", adminSecret);
        setView("selectGame");
        fetchGames(selectedDate);
      } else {
        setError("Invalid admin secret.");
      }
    } catch {
      setError("Network error connecting to API.");
    }
  };

  const fetchGames = async (date: string) => {
    setIsLoadingGames(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/sim/games?date=${date}`, {
        headers: { "x-admin-secret": adminSecret },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Failed to fetch games");
      }
      const data = await res.json();
      setGames(data.data || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to fetch games");
    } finally {
      setIsLoadingGames(false);
    }
  };

  const handleSelectGame = async (game: Game) => {
    setSelectedGame(game);
    setView("buildLineup");
    setIsLoadingRoster(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/sim/box-score?bdlGameId=${game.bdlGameId}`, {
        headers: { "x-admin-secret": adminSecret },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Failed to fetch roster");
      }
      const data = await res.json();
      setRosterData(data);
      setLineup([
        { role: "guard", player: null },
        { role: "forward", player: null },
        { role: "wildcard", player: null },
      ]);
      setActiveSlotIndex(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to fetch roster");
    } finally {
      setIsLoadingRoster(false);
    }
  };

  const handleSlotClick = (idx: number) => {
    setActiveSlotIndex((prev) => (prev === idx ? null : idx));
  };

  const handlePlayerClick = (player: Player) => {
    const alreadyInLineup = lineup.some((s) => s.player?.bdlPlayerId === player.bdlPlayerId);
    if (alreadyInLineup) return;

    if (activeSlotIndex !== null) {
      setLineup((prev) => {
        const next = [...prev];
        next[activeSlotIndex] = { ...next[activeSlotIndex], player };
        return next;
      });
      setActiveSlotIndex(null);
    } else {
      setLineup((prev) => {
        const next = [...prev];
        const emptySlotIndex = next.findIndex((s) => !s.player);
        if (emptySlotIndex !== -1) {
          next[emptySlotIndex] = { ...next[emptySlotIndex], player };
        }
        return next;
      });
    }
  };

  const handleRemovePlayer = (index: number) => {
    setLineup((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], player: null };
      return next;
    });
    setActiveSlotIndex(index);
  };

  const handleRunSimulation = async () => {
    const isFull = lineup.every((s) => s.player !== null);
    if (!isFull || !selectedGame) return;

    setView("simulation");
    setIsSimulating(true);
    setCurrentQuarter(0);
    setError(null);

    try {
      const payload = {
        bdlGameId: selectedGame.bdlGameId,
        players: lineup.map((s) => ({
          bdlPlayerId: s.player!.bdlPlayerId,
          role: s.role,
        })),
        winThreshold: 100,
      };

      const res = await fetch("/api/admin/sim/run", {
        method: "POST",
        headers: {
          "x-admin-secret": adminSecret,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Simulation failed");
      }
      const data: SimResult = await res.json();
      setSimResult(data);

      for (let i = 1; i <= 4; i++) {
        await new Promise((resolve) => setTimeout(resolve, 1400));
        setCurrentQuarter(i);
      }

      await new Promise((resolve) => setTimeout(resolve, 800));
      setView("results");
      setIsSimulating(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Simulation failed");
      setView("buildLineup");
      setIsSimulating(false);
    }
  };

  const handleStartOver = () => {
    setView("selectGame");
    setSimResult(null);
    setCurrentQuarter(0);
    setSelectedGame(null);
    setSeedStatus("idle");
    setSeedMessage(null);
    setClearStatus("idle");
    setLockStatus("idle");
    setLockMessage(null);
    setLockResult(null);
    setResolveStatus("idle");
    setResolveMessage(null);
    setSlateJobMessage(null);
    setFetchSlateStatus("idle");
  };

  const handleFetchTodaySlate = async () => {
    setFetchSlateStatus("loading");
    setSlateJobMessage(null);
    try {
      const res = await fetch("/api/admin/slates/today", {
        headers: { "x-admin-secret": adminSecret },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data.error as string) || "No slate found for today");
      setSlateJobId(String((data as { slateId: number }).slateId));
      setFetchSlateStatus("success");
    } catch (err: unknown) {
      setFetchSlateStatus("error");
      setSlateJobMessage(err instanceof Error ? err.message : "Failed to fetch today's slate");
    }
  };

  const handleLockSlate = async () => {
    if (!slateJobId) return;
    setLockStatus("loading");
    setResolveStatus("idle");
    setSlateJobMessage(null);
    try {
      const res = await fetch(`/api/admin/slates/${slateJobId}/lock`, {
        method: "POST",
        headers: { "x-admin-secret": adminSecret },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data.error as string) || "Lock job failed");
      const d = data as { globalEntries: number; leagueSessionsCreated: number; byeEntriesCreated: number };
      setLockStatus("success");
      setSlateJobMessage(
        `Lock complete — ${d.globalEntries} global entries, ${d.leagueSessionsCreated} league sessions, ${d.byeEntriesCreated} bye entries.`
      );
    } catch (err: unknown) {
      setLockStatus("error");
      setSlateJobMessage(err instanceof Error ? err.message : "Lock job failed");
    }
  };

  const handleResolveSlate = async () => {
    if (!slateJobId) return;
    setResolveStatus("loading");
    setLockStatus("idle");
    setSlateJobMessage(null);
    try {
      const res = await fetch(`/api/admin/slates/${slateJobId}/resolve`, {
        method: "POST",
        headers: { "x-admin-secret": adminSecret },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data.error as string) || "Resolution job failed");
      const d = data as { entriesScored: number; h2hResultsWritten: number; leaguesRebuilt: number };
      setResolveStatus("success");
      setSlateJobMessage(
        `Resolution complete — ${d.entriesScored} entries scored, ${d.h2hResultsWritten} H2H results written, ${d.leaguesRebuilt} league(s) rebuilt.`
      );
    } catch (err: unknown) {
      setResolveStatus("error");
      setSlateJobMessage(err instanceof Error ? err.message : "Resolution job failed");
    }
  };

  const handleLockSlateById = async () => {
    const id = parseInt(lockSlateId);
    if (isNaN(id) || id <= 0) {
      setLockStatus("error");
      setLockMessage("Please enter a valid slate ID.");
      return;
    }
    setLockStatus("loading");
    setLockMessage(null);
    setLockResult(null);
    try {
      const res = await fetch(`/api/admin/slates/${id}/lock`, {
        method: "POST",
        headers: { "x-admin-secret": adminSecret },
      });
      let data: Record<string, unknown>;
      try {
        data = await res.json();
      } catch {
        throw new Error(`Non-JSON response (HTTP ${res.status})`);
      }
      if (!res.ok) throw new Error((data.error as string) || `Lock failed (HTTP ${res.status})`);
      setLockStatus("success");
      setLockResult(data);
      setLockMessage(
        `Slate ${data.slateId} (${data.gameDate}) locked. Global session: ${(data.globalSession as { sessionId: number; entriesCreated: number } | null)?.sessionId ?? "none"} (${(data.globalSession as { sessionId: number; entriesCreated: number } | null)?.entriesCreated ?? 0} entries). League sessions: ${data.leagueSessionsCount}. Schedules played: ${data.schedulesMarkedPlayed}.`
      );
    } catch (err: unknown) {
      setLockStatus("error");
      setLockMessage(err instanceof Error ? err.message : "Lock failed");
    }
  };

  const handleResolveSlateById = async () => {
    const id = parseInt(lockSlateId);
    if (isNaN(id) || id <= 0) {
      setResolveStatus("error");
      setResolveMessage("Please enter a valid slate ID.");
      return;
    }
    setResolveStatus("loading");
    setResolveMessage(null);
    try {
      const res = await fetch(`/api/admin/slates/${id}/resolve`, {
        method: "POST",
        headers: { "x-admin-secret": adminSecret },
      });
      let data: Record<string, unknown>;
      try {
        data = await res.json();
      } catch {
        throw new Error(`Non-JSON response (HTTP ${res.status})`);
      }
      if (!res.ok) throw new Error((data.error as string) || `Resolution failed (HTTP ${res.status})`);
      const d = data as { entriesScored: number; h2hResultsWritten: number; leaguesRebuilt: number };
      setResolveStatus("success");
      setResolveMessage(
        `Resolution complete — ${d.entriesScored} entries scored, ${d.h2hResultsWritten} H2H results written, ${d.leaguesRebuilt} league(s) standings rebuilt.`
      );
    } catch (err: unknown) {
      setResolveStatus("error");
      setResolveMessage(err instanceof Error ? err.message : "Resolution failed");
    }
  };

  const handleSeedData = async () => {
    if (!simResult || !selectedGame) return;
    setSeedStatus("loading");
    setSeedMessage(null);
    try {
      const payload = {
        simResult,
        gameState: seedGameState,
        homeTeam: selectedGame.homeTeam?.abbreviation ?? "HOME",
        awayTeam: selectedGame.visitorTeam?.abbreviation ?? "AWAY",
      };
      const res = await fetch("/api/admin/sim/seed", {
        method: "POST",
        headers: { "x-admin-secret": adminSecret, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      let data: Record<string, unknown>;
      try {
        data = await res.json();
      } catch {
        throw new Error(`API server returned a non-JSON response (HTTP ${res.status}). The server may be starting up — wait a few seconds and try again.`);
      }
      if (!res.ok) throw new Error((data.error as string) || `Seed failed (HTTP ${res.status})`);
      setSeedStatus("success");
      setSeedMessage((data.message as string) ?? "Demo data seeded successfully.");
    } catch (err: unknown) {
      setSeedStatus("error");
      setSeedMessage(err instanceof Error ? err.message : "Seed failed");
    }
  };

  const handleClearDemo = async () => {
    setClearStatus("loading");
    try {
      const res = await fetch("/api/admin/sim/reset-demo", {
        method: "POST",
        headers: { "x-admin-secret": adminSecret, "Content-Type": "application/json" },
      });
      let data: Record<string, unknown>;
      try {
        data = await res.json();
      } catch {
        throw new Error(`API server returned a non-JSON response (HTTP ${res.status}). The server may be starting up — wait a few seconds and try again.`);
      }
      if (!res.ok) throw new Error((data.error as string) || "Reset failed");
      setClearStatus("success");
      setSeedStatus("idle");
      setSeedMessage(null);
    } catch (err: unknown) {
      setClearStatus("error");
      setSeedMessage(err instanceof Error ? err.message : "Reset failed");
    }
  };

  const isLineupFull = lineup.every((s) => s.player !== null);
  const isWin = simResult?.outcome === "WIN";

  if (view === "login") {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4 font-mono dark">
        <div className="w-full max-w-md space-y-8">
          <div className="flex flex-col items-center space-y-4">
            <div className="h-16 w-16 bg-primary/10 rounded-full flex items-center justify-center border border-primary/20">
              <Terminal className="h-8 w-8 text-primary" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">Admin Simulator</h1>
            <p className="text-sm text-muted-foreground text-center">
              Authenticate to access the fantasy scoring ingestion engine.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="secret" className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
                Admin Secret
              </label>
              <div className="relative">
                <Shield className="absolute left-3 top-3 h-5 w-5 text-muted-foreground" />
                <input
                  id="secret"
                  type="password"
                  value={adminSecret}
                  onChange={(e) => setAdminSecret(e.target.value)}
                  className="flex h-11 w-full rounded-md border border-input bg-card px-10 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                  placeholder="Enter secret key..."
                  data-testid="input-admin-secret"
                />
              </div>
            </div>
            {error && (
              <div className="text-sm text-destructive flex items-center gap-2 bg-destructive/10 p-3 rounded-md border border-destructive/20">
                <AlertCircle className="h-4 w-4 flex-shrink-0" />
                {error}
              </div>
            )}
            <button
              type="submit"
              className="inline-flex items-center justify-center rounded-md text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 h-11 w-full uppercase tracking-wider transition-colors"
              data-testid="button-login"
            >
              Initialize Session
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground dark font-mono flex flex-col">
      <header className="border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3 text-primary">
            <Terminal className="h-5 w-5" />
            <span className="font-bold uppercase tracking-wider text-sm">Sim Engine v2.0</span>
          </div>
          <div className="flex items-center gap-4 text-xs text-muted-foreground uppercase tracking-widest">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-green-500 animate-pulse"></span>
              Connected
            </span>
            <button onClick={() => { sessionStorage.removeItem("admin_secret"); setView("login"); }} className="hover:text-foreground transition-colors" data-testid="button-disconnect">
              Disconnect
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl mx-auto w-full p-4 md:p-6 lg:p-8">
        {view === "selectGame" && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="flex flex-col md:flex-row gap-4 items-end justify-between border-b border-border pb-6">
              <div>
                <h2 className="text-2xl font-bold tracking-tight">Select Target Game</h2>
                <p className="text-muted-foreground text-sm mt-1">Search past WNBA games via BallDontLie API.</p>
              </div>
              <div className="flex gap-3 w-full md:w-auto">
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="flex h-10 w-full md:w-48 rounded-md border border-input bg-card px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                  data-testid="input-date"
                />
                <button
                  onClick={() => fetchGames(selectedDate)}
                  disabled={isLoadingGames}
                  className="inline-flex items-center justify-center rounded-md text-sm font-medium bg-secondary text-secondary-foreground hover:bg-secondary/80 h-10 px-4 whitespace-nowrap transition-colors"
                  data-testid="button-search-games"
                >
                  {isLoadingGames ? <Activity className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4 mr-2" />}
                  {isLoadingGames ? "Querying..." : "Search"}
                </button>
              </div>
            </div>

            {error && (
              <div className="text-sm text-destructive flex items-center gap-2 bg-destructive/10 p-3 rounded-md border border-destructive/20">
                <AlertCircle className="h-4 w-4 flex-shrink-0" />
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {games.length === 0 && !isLoadingGames && !error && (
                <div className="col-span-full py-12 text-center text-muted-foreground border border-dashed border-border rounded-lg bg-card/20">
                  No records found for {selectedDate}. Try a different date.
                </div>
              )}
              {games.map((game) => (
                <button
                  key={game.bdlGameId}
                  onClick={() => handleSelectGame(game)}
                  className="flex flex-col text-left p-4 rounded-lg border border-border bg-card hover:border-primary/50 hover:bg-primary/5 transition-all group"
                  data-testid={`card-game-${game.bdlGameId}`}
                >
                  <div className="flex justify-between items-start mb-4 w-full">
                    <span className="text-xs font-medium px-2 py-1 rounded bg-secondary text-secondary-foreground">
                      {game.status}
                    </span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors" />
                  </div>
                  <div className="flex justify-between items-center w-full">
                    <div className="text-center flex-1">
                      <div className="text-2xl font-bold">{game.homeTeamScore ?? 0}</div>
                      <div className="text-sm text-muted-foreground truncate" title={game.homeTeam?.fullName ?? ""}>
                        {game.homeTeam?.abbreviation ?? "—"}
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground px-4">VS</div>
                    <div className="text-center flex-1">
                      <div className="text-2xl font-bold">{game.visitorTeamScore ?? 0}</div>
                      <div className="text-sm text-muted-foreground truncate" title={game.visitorTeam?.fullName ?? ""}>
                        {game.visitorTeam?.abbreviation ?? "—"}
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            </div>

            {/* Lock + Resolve Slate Panels */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Lock Slate Panel */}
              <div className="border border-border rounded-lg bg-card overflow-hidden" data-testid="lock-slate-panel">
                <div className="bg-secondary/30 px-5 py-3 border-b border-border flex items-center gap-3">
                  <Lock className="h-4 w-4 text-primary" />
                  <span className="text-sm font-bold uppercase tracking-widest">Lock Slate</span>
                </div>
                <div className="p-5 space-y-4">
                  <p className="text-xs text-muted-foreground">
                    Trigger the tip-off lock job for a slate. Creates game sessions and entries for the global pool and all active league H2H matchups. Safe to re-run — duplicates are skipped.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-end">
                    <div className="space-y-1 flex-shrink-0">
                      <label className="text-xs uppercase tracking-widest text-muted-foreground font-medium">Slate ID</label>
                      <input
                        type="number"
                        value={lockSlateId}
                        onChange={(e) => { setLockSlateId(e.target.value); setLockStatus("idle"); setLockMessage(null); setLockResult(null); setResolveStatus("idle"); setResolveMessage(null); }}
                        placeholder="e.g. 1"
                        className="flex h-9 w-32 rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                        data-testid="input-lock-slate-id"
                        disabled={lockStatus === "loading" || resolveStatus === "loading"}
                      />
                    </div>
                    <button
                      onClick={handleLockSlateById}
                      disabled={lockStatus === "loading" || resolveStatus === "loading" || !lockSlateId}
                      className="inline-flex items-center justify-center rounded-md text-sm font-bold bg-primary text-primary-foreground hover:bg-primary/90 h-9 px-5 uppercase tracking-wider transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex-shrink-0"
                      data-testid="button-lock-slate"
                    >
                      {lockStatus === "loading" ? (
                        <><Activity className="h-3.5 w-3.5 animate-spin mr-2" /> Locking...</>
                      ) : (
                        <><Lock className="h-3.5 w-3.5 mr-2" /> Lock Slate</>
                      )}
                    </button>
                  </div>

                  {lockStatus === "success" && lockMessage && (
                    <div className="bg-primary/10 border border-primary/20 rounded-md p-3 text-xs text-primary space-y-1">
                      <div className="flex items-center gap-2 font-bold">
                        <CheckCircle2 className="h-3.5 w-3.5 flex-shrink-0" />
                        Lock job completed
                      </div>
                      <p className="text-primary/80">{lockMessage}</p>
                      {lockResult && (lockResult.leagueSessions as unknown[]).length > 0 && (
                        <div className="mt-2 space-y-1">
                          {(lockResult.leagueSessions as Array<{ leagueId: number; sessionId: number; entriesCreated: number }>).map((s) => (
                            <div key={s.sessionId} className="text-primary/70">
                              League {s.leagueId} → session {s.sessionId} ({s.entriesCreated} entries)
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {lockStatus === "error" && lockMessage && (
                    <div className="bg-destructive/10 border border-destructive/20 rounded-md p-3 text-xs text-destructive flex items-start gap-2">
                      <AlertCircle className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
                      <span>{lockMessage}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Resolve Slate Panel */}
              <div className="border border-border rounded-lg bg-card overflow-hidden" data-testid="resolve-slate-panel">
                <div className="bg-secondary/30 px-5 py-3 border-b border-border flex items-center gap-3">
                  <Play className="h-4 w-4 text-primary" />
                  <span className="text-sm font-bold uppercase tracking-widest">Resolve Slate</span>
                </div>
                <div className="p-5 space-y-4">
                  <p className="text-xs text-muted-foreground">
                    Run the resolution job after all games on a slate reach final status. Scores entries, assigns global ranks, determines H2H winners, and rebuilds league standings. Idempotent — safe to re-run.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-end">
                    <div className="space-y-1 flex-shrink-0">
                      <label className="text-xs uppercase tracking-widest text-muted-foreground font-medium">Slate ID</label>
                      <div className="flex h-9 w-32 rounded-md border border-input bg-background px-3 py-1 text-sm items-center text-muted-foreground">
                        {lockSlateId || <span className="italic text-xs">same as left</span>}
                      </div>
                    </div>
                    <button
                      onClick={handleResolveSlateById}
                      disabled={resolveStatus === "loading" || lockStatus === "loading" || !lockSlateId}
                      className="inline-flex items-center justify-center rounded-md text-sm font-bold bg-secondary text-secondary-foreground hover:bg-secondary/80 h-9 px-5 uppercase tracking-wider transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex-shrink-0"
                      data-testid="button-resolve-slate"
                    >
                      {resolveStatus === "loading" ? (
                        <><Activity className="h-3.5 w-3.5 animate-spin mr-2" /> Resolving...</>
                      ) : (
                        <><Play className="h-3.5 w-3.5 mr-2" /> Resolve Slate</>
                      )}
                    </button>
                  </div>

                  {resolveStatus === "success" && resolveMessage && (
                    <div className="bg-primary/10 border border-primary/20 rounded-md p-3 text-xs text-primary space-y-1">
                      <div className="flex items-center gap-2 font-bold">
                        <CheckCircle2 className="h-3.5 w-3.5 flex-shrink-0" />
                        Resolution job completed
                      </div>
                      <p className="text-primary/80">{resolveMessage}</p>
                    </div>
                  )}

                  {resolveStatus === "error" && resolveMessage && (
                    <div className="bg-destructive/10 border border-destructive/20 rounded-md p-3 text-xs text-destructive flex items-start gap-2">
                      <AlertCircle className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
                      <span>{resolveMessage}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {view === "buildLineup" && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="flex items-center justify-between">
              <div>
                <button
                  onClick={() => setView("selectGame")}
                  className="text-xs text-muted-foreground hover:text-primary mb-2 flex items-center gap-1 uppercase tracking-wider transition-colors"
                  data-testid="button-back-to-games"
                >
                  <ChevronLeft className="h-3 w-3" /> Back to Games
                </button>
                <h2 className="text-2xl font-bold tracking-tight">
                  {selectedGame?.homeTeam?.abbreviation ?? "?"} vs {selectedGame?.visitorTeam?.abbreviation ?? "?"}
                </h2>
                <p className="text-muted-foreground text-sm mt-1">Select one Guard, one Forward, and one Wild Card.</p>
              </div>
              {isLineupFull && (
                <button
                  onClick={handleRunSimulation}
                  className="inline-flex items-center justify-center rounded-md text-sm font-bold bg-primary text-primary-foreground hover:bg-primary/90 h-11 px-6 uppercase tracking-widest transition-colors"
                  data-testid="button-run-simulation"
                >
                  Run Simulation
                </button>
              )}
            </div>

            {error && (
              <div className="text-sm text-destructive flex items-center gap-2 bg-destructive/10 p-3 rounded-md border border-destructive/20">
                <AlertCircle className="h-4 w-4 flex-shrink-0" />
                {error}
              </div>
            )}

            {activeSlotIndex !== null && (
              <div className="text-xs text-primary bg-primary/10 border border-primary/20 rounded-md px-3 py-2 flex items-center gap-2">
                <Activity className="h-3 w-3 animate-pulse" />
                Assigning to <span className="font-bold uppercase">{lineup[activeSlotIndex].role}</span> slot — click a player below, or click the slot again to cancel.
              </div>
            )}

            <div className="grid grid-cols-3 gap-3">
              {lineup.map((slot, idx) => {
                const isActive = activeSlotIndex === idx;
                return (
                  <button
                    key={slot.role}
                    onClick={() => handleSlotClick(idx)}
                    className={`p-3 rounded-lg border transition-all text-left w-full ${
                      isActive
                        ? "border-primary ring-1 ring-primary bg-primary/10"
                        : slot.player
                        ? "border-primary/40 bg-primary/5 hover:border-primary/60"
                        : "border-dashed border-border bg-card/20 hover:border-primary/40"
                    }`}
                    data-testid={`slot-${slot.role}`}
                  >
                    <div className="text-xs uppercase tracking-widest text-muted-foreground mb-2 font-bold flex justify-between items-center">
                      {slot.role}
                      {isActive && <span className="text-primary text-[10px] normal-case tracking-normal">selecting...</span>}
                    </div>
                    {slot.player ? (
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-medium leading-tight">{slot.player.name}</div>
                          <div className="text-xs text-muted-foreground mt-0.5">{slot.player.team}</div>
                        </div>
                        <span
                          role="button"
                          onClick={(e) => { e.stopPropagation(); handleRemovePlayer(idx); }}
                          className="text-muted-foreground hover:text-destructive transition-colors flex-shrink-0 mt-0.5"
                          data-testid={`button-remove-${slot.role}`}
                        >
                          <XCircle className="h-4 w-4" />
                        </span>
                      </div>
                    ) : (
                      <div className="text-xs text-muted-foreground italic">
                        {isActive ? "Click a player →" : "Click to select"}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {isLoadingRoster ? (
              <div className="flex items-center justify-center py-16 text-muted-foreground">
                <Activity className="h-6 w-6 animate-spin mr-3" />
                Loading roster...
              </div>
            ) : rosterData && Object.keys(rosterData.byTeam).length > 0 ? (
              <div className="space-y-4">
                {Object.entries(rosterData.byTeam).map(([teamAbbr, teamPlayers]) => (
                  <div key={teamAbbr} className="border border-border rounded-lg overflow-hidden">
                    <div className="bg-secondary/30 px-4 py-2 border-b border-border">
                      <span className="text-xs font-bold uppercase tracking-widest text-primary">{teamAbbr}</span>
                    </div>
                    <table className="w-full text-sm text-left">
                      <thead className="text-xs text-muted-foreground uppercase bg-secondary/10 border-b border-border">
                        <tr>
                          <th className="px-4 py-2 font-medium">Player</th>
                          <th className="px-4 py-2 font-medium text-right">PTS</th>
                          <th className="px-4 py-2 font-medium text-right">REB</th>
                          <th className="px-4 py-2 font-medium text-right">AST</th>
                          <th className="px-4 py-2 font-medium text-right">STL</th>
                          <th className="px-4 py-2 font-medium text-right">BLK</th>
                          <th className="px-4 py-2 font-medium text-right">TOV</th>
                        </tr>
                      </thead>
                      <tbody>
                        {teamPlayers.map((player) => {
                          const isSelected = lineup.some((s) => s.player?.bdlPlayerId === player.bdlPlayerId);
                          const isTargetable = activeSlotIndex !== null && !isSelected;
                          return (
                            <tr
                              key={player.bdlPlayerId}
                              onClick={() => !isSelected && handlePlayerClick(player)}
                              className={`border-b border-border/50 transition-colors ${
                                isSelected
                                  ? "opacity-40 bg-secondary/10 cursor-not-allowed"
                                  : isTargetable
                                  ? "hover:bg-primary/20 cursor-pointer bg-primary/5"
                                  : "hover:bg-primary/10 cursor-pointer"
                              }`}
                              data-testid={`row-player-${player.bdlPlayerId}`}
                            >
                              <td className="px-4 py-2.5 font-medium">
                                <span className="flex items-center gap-2">
                                  {isSelected && <CheckCircle2 className="h-3 w-3 text-primary flex-shrink-0" />}
                                  {player.name}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-right">{player.stats.pts}</td>
                              <td className="px-4 py-2.5 text-right">{player.stats.reb}</td>
                              <td className="px-4 py-2.5 text-right">{player.stats.ast}</td>
                              <td className="px-4 py-2.5 text-right">{player.stats.stl}</td>
                              <td className="px-4 py-2.5 text-right">{player.stats.blk}</td>
                              <td className="px-4 py-2.5 text-right">{player.stats.tov}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            ) : (
              !isLoadingRoster && (
                <div className="py-12 text-center text-muted-foreground border border-dashed border-border rounded-lg bg-card/20">
                  No player data available for this game.
                </div>
              )
            )}
          </div>
        )}

        {view === "simulation" && simResult && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="border-b border-border pb-4">
              <h2 className="text-2xl font-bold tracking-tight">Simulation Running</h2>
              <p className="text-muted-foreground text-sm mt-1">Quarter-by-quarter breakdown for each player.</p>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Progress</span>
                <span>{currentQuarter < 4 ? `Q${currentQuarter + 1} incoming...` : "Finalizing..."}</span>
              </div>
              <div className="h-2 bg-secondary rounded-full overflow-hidden">
                <motion.div
                  className="h-full bg-primary"
                  initial={{ width: 0 }}
                  animate={{ width: `${(currentQuarter / 4) * 100}%` }}
                  transition={{ duration: 0.5 }}
                />
              </div>
              <div className="flex gap-2 text-xs text-muted-foreground">
                {["Q1", "Q2", "Q3", "Q4"].map((q, idx) => (
                  <span key={q} className={`px-2 py-0.5 rounded ${currentQuarter > idx ? "bg-primary/20 text-primary font-bold" : "bg-secondary/20"}`}>{q}</span>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {simResult.players.map((player) => (
                <div key={player.bdlPlayerId} className="border border-border bg-card rounded-lg overflow-hidden">
                  <div className="bg-secondary/20 px-4 py-3 border-b border-border">
                    <div className="font-bold text-sm">{player.name}</div>
                    <div className="text-xs text-muted-foreground uppercase tracking-widest">{player.role} · {player.team}</div>
                  </div>
                  <div className="p-4 space-y-3">
                    <AnimatePresence mode="wait">
                      {currentQuarter > 0 && player.quarters[currentQuarter - 1] ? (
                        <motion.div
                          key={currentQuarter}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="space-y-2"
                        >
                          <div className="text-xs uppercase tracking-widest text-muted-foreground">
                            Cumulative after {player.quarters[currentQuarter - 1].quarterLabel}
                          </div>
                          <div className="grid grid-cols-3 gap-1 text-center text-xs">
                            {[
                              { label: "PTS", val: player.quarters[currentQuarter - 1].cumulativeStats.pts },
                              { label: "REB", val: player.quarters[currentQuarter - 1].cumulativeStats.reb },
                              { label: "AST", val: player.quarters[currentQuarter - 1].cumulativeStats.ast },
                              { label: "STL", val: player.quarters[currentQuarter - 1].cumulativeStats.stl },
                              { label: "BLK", val: player.quarters[currentQuarter - 1].cumulativeStats.blk },
                              { label: "TOV", val: player.quarters[currentQuarter - 1].cumulativeStats.tov },
                            ].map(({ label, val }) => (
                              <div key={label} className="bg-secondary/20 rounded p-1.5">
                                <div className="font-bold">{val}</div>
                                <div className="text-muted-foreground text-[10px]">{label}</div>
                              </div>
                            ))}
                          </div>
                          <div className="flex justify-between items-center pt-1 border-t border-border/50">
                            <span className="text-xs text-muted-foreground uppercase tracking-widest">Fantasy Score</span>
                            <span className="text-lg font-bold text-primary">
                              {player.quarters[currentQuarter - 1].cumulativeFantasyScore.toFixed(1)}
                            </span>
                          </div>
                        </motion.div>
                      ) : (
                        <motion.div
                          key="waiting"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          className="text-xs text-muted-foreground py-4 text-center"
                        >
                          Awaiting quarter data...
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {view === "simulation" && !simResult && (
          <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-6">
            <Activity className="h-12 w-12 text-primary animate-pulse" />
            <h2 className="text-xl font-bold tracking-widest uppercase">Processing Simulation</h2>
            <p className="text-muted-foreground text-sm">Fetching box scores and evaluating scoring engine...</p>
          </div>
        )}

        {view === "results" && simResult && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="flex items-center justify-between border-b border-border pb-6">
              <div>
                <h2 className="text-3xl font-bold tracking-tight">Simulation Complete</h2>
                <p className="text-muted-foreground text-sm mt-1">Final evaluated fantasy metrics.</p>
              </div>
              <button
                onClick={handleStartOver}
                className="inline-flex items-center justify-center rounded-md text-sm font-medium bg-secondary text-secondary-foreground hover:bg-secondary/80 h-10 px-4 uppercase tracking-widest transition-colors"
                data-testid="button-start-over"
              >
                <RotateCcw className="h-4 w-4 mr-2" /> Start Over
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="md:col-span-1">
                <div
                  className={`p-6 rounded-lg border flex flex-col items-center justify-center text-center ${isWin ? "bg-primary/10 border-primary/30" : "bg-destructive/10 border-destructive/30"}`}
                  data-testid="results-summary-card"
                >
                  <div className="text-xs uppercase tracking-widest text-muted-foreground mb-2">Total Lineup Score</div>
                  <div className="text-6xl font-bold mb-4" data-testid="text-total-score">{simResult.totalLineupScore.toFixed(1)}</div>
                  <div className="text-xs text-muted-foreground mb-3">
                    Threshold: {simResult.winThreshold} pts
                  </div>
                  {isWin ? (
                    <div
                      className="inline-flex items-center px-4 py-2 rounded-full bg-primary/20 text-primary text-sm font-bold tracking-widest uppercase"
                      data-testid="badge-win"
                    >
                      <CheckCircle2 className="h-4 w-4 mr-2" /> WIN
                    </div>
                  ) : (
                    <div
                      className="inline-flex items-center px-4 py-2 rounded-full bg-destructive/20 text-destructive text-sm font-bold tracking-widest uppercase"
                      data-testid="badge-loss"
                    >
                      <XCircle className="h-4 w-4 mr-2" /> LOSS
                    </div>
                  )}
                </div>
              </div>

              <div className="md:col-span-2 space-y-4">
                {simResult.players.map((player) => (
                  <div key={player.bdlPlayerId} className="border border-border bg-card rounded-lg overflow-hidden">
                    <div className="bg-secondary/30 p-4 border-b border-border flex justify-between items-center">
                      <div>
                        <div className="font-bold text-lg">{player.name}</div>
                        <div className="text-xs text-muted-foreground uppercase tracking-widest">{player.role} · {player.team}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs text-muted-foreground uppercase tracking-widest mb-1">Fantasy Score</div>
                        <div className="text-2xl font-bold text-primary" data-testid={`score-player-${player.bdlPlayerId}`}>{player.finalFantasyScore.toFixed(1)}</div>
                      </div>
                    </div>
                    <div className="p-4 grid grid-cols-9 gap-1 text-center text-xs border-b border-border/50">
                      {[
                        { label: "PTS", val: player.finalStats.pts },
                        { label: "REB", val: player.finalStats.reb },
                        { label: "AST", val: player.finalStats.ast },
                        { label: "STL", val: player.finalStats.stl },
                        { label: "BLK", val: player.finalStats.blk },
                        { label: "TOV", val: player.finalStats.tov },
                        { label: "OREB", val: player.finalStats.oreb },
                        { label: "FGA", val: player.finalStats.fga },
                        { label: "FTA", val: player.finalStats.fta },
                      ].map(({ label, val }) => (
                        <div key={label} className="bg-secondary/20 rounded p-1">
                          <div className="font-bold">{val}</div>
                          <div className="text-muted-foreground text-[9px]">{label}</div>
                        </div>
                      ))}
                    </div>
                    <div className="max-h-[200px] overflow-y-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="text-muted-foreground uppercase bg-card sticky top-0 border-b border-border">
                          <tr>
                            <th className="px-4 py-2 font-medium">Category</th>
                            <th className="px-4 py-2 font-medium">Description</th>
                            <th className="px-4 py-2 font-medium text-right">Points</th>
                          </tr>
                        </thead>
                        <tbody>
                          {player.scoringEvents.map((event, idx) => (
                            <tr key={idx} className="border-b border-border/30 hover:bg-secondary/10">
                              <td className="px-4 py-2">
                                <span className="px-2 py-0.5 rounded bg-secondary/50 text-muted-foreground text-[10px] uppercase">
                                  {event.category}
                                </span>
                              </td>
                              <td className="px-4 py-2 text-muted-foreground">{event.description}</td>
                              <td className={`px-4 py-2 text-right font-bold ${event.points > 0 ? "text-primary" : "text-destructive"}`}>
                                {event.points > 0 ? "+" : ""}{event.points}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Seed App Data Panel */}
            <div className="border border-border rounded-lg bg-card overflow-hidden" data-testid="seed-panel">
              <div className="bg-secondary/30 px-5 py-3 border-b border-border flex items-center gap-3">
                <Database className="h-4 w-4 text-primary" />
                <span className="text-sm font-bold uppercase tracking-widest">Seed App Data</span>
              </div>
              <div className="p-5 space-y-4">
                <p className="text-xs text-muted-foreground">
                  Push this simulation's results into the app database so the mobile UI can be reviewed with realistic data. The data is tied to a designated demo account and does not affect real users.
                </p>

                <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                  <div className="space-y-1 flex-shrink-0">
                    <label className="text-xs uppercase tracking-widest text-muted-foreground font-medium">Game State</label>
                    <select
                      value={seedGameState}
                      onChange={(e) => setSeedGameState(e.target.value as "scheduled" | "live" | "final")}
                      className="flex h-9 rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                      data-testid="select-seed-game-state"
                      disabled={seedStatus === "loading"}
                    >
                      <option value="scheduled">Scheduled — lineup locked, no scores yet</option>
                      <option value="live">Live — Q1–Q3 stats populated</option>
                      <option value="final">Final — full game stats and leaderboard</option>
                    </select>
                  </div>

                  <button
                    onClick={handleSeedData}
                    disabled={seedStatus === "loading" || clearStatus === "loading"}
                    className="inline-flex items-center justify-center rounded-md text-sm font-bold bg-primary text-primary-foreground hover:bg-primary/90 h-9 px-5 uppercase tracking-wider transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex-shrink-0"
                    data-testid="button-seed-now"
                  >
                    {seedStatus === "loading" ? (
                      <><Activity className="h-3.5 w-3.5 animate-spin mr-2" /> Seeding...</>
                    ) : seedStatus === "success" ? (
                      <><CheckCircle2 className="h-3.5 w-3.5 mr-2" /> Re-seed</>
                    ) : (
                      <><Database className="h-3.5 w-3.5 mr-2" /> Seed Now</>
                    )}
                  </button>
                </div>

                {seedStatus === "success" && seedMessage && (
                  <div className="bg-primary/10 border border-primary/20 rounded-md p-3 text-xs text-primary space-y-1">
                    <div className="flex items-center gap-2 font-bold">
                      <CheckCircle2 className="h-3.5 w-3.5 flex-shrink-0" />
                      Seeded successfully
                    </div>
                    <p className="text-primary/80">{seedMessage}</p>
                    <p className="text-primary/70 mt-1">
                      Screens to check: <span className="font-bold">Home</span> (today's game) · <span className="font-bold">Picks</span> (locked lineup) {seedGameState !== "scheduled" && (<>· <span className="font-bold">Live</span> (scores &amp; events) · <span className="font-bold">Leaderboard</span> (rankings)</>)}
                    </p>
                  </div>
                )}

                {seedStatus === "error" && seedMessage && (
                  <div className="bg-destructive/10 border border-destructive/20 rounded-md p-3 text-xs text-destructive flex items-start gap-2">
                    <AlertCircle className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
                    <span>{seedMessage}</span>
                  </div>
                )}

                {clearStatus === "error" && !seedMessage && (
                  <div className="bg-destructive/10 border border-destructive/20 rounded-md p-3 text-xs text-destructive flex items-start gap-2">
                    <AlertCircle className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
                    <span>Failed to clear demo data</span>
                  </div>
                )}

                <div className="flex items-center justify-between pt-1 border-t border-border/50">
                  {clearStatus === "success" ? (
                    <span className="text-xs text-primary flex items-center gap-1.5">
                      <CheckCircle2 className="h-3 w-3" /> Demo data cleared
                    </span>
                  ) : (
                    <button
                      onClick={handleClearDemo}
                      disabled={clearStatus === "loading" || seedStatus === "loading"}
                      className="text-xs text-muted-foreground hover:text-destructive transition-colors flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                      data-testid="button-clear-demo"
                    >
                      {clearStatus === "loading" ? (
                        <><Activity className="h-3 w-3 animate-spin" /> Clearing...</>
                      ) : (
                        <><Trash2 className="h-3 w-3" /> Clear Demo Data</>
                      )}
                    </button>
                  )}
                  <span className="text-[10px] text-muted-foreground/50">demo@fullcourtpress.app</span>
                </div>
              </div>
            </div>

            {/* Slate Jobs Panel */}
            <div className="border border-border rounded-lg bg-card overflow-hidden" data-testid="slate-jobs-panel">
              <div className="bg-secondary/30 px-5 py-3 border-b border-border flex items-center gap-3">
                <Lock className="h-4 w-4 text-primary" />
                <span className="text-sm font-bold uppercase tracking-widest">Slate Jobs</span>
              </div>
              <div className="p-5 space-y-4">
                <p className="text-xs text-muted-foreground">
                  Run the lock job (creates sessions at tip-off) or the resolution job (scores entries, writes H2H results, rebuilds standings) for any slate.
                </p>

                <div className="flex flex-col sm:flex-row gap-3 items-end">
                  <div className="flex-1 space-y-1">
                    <label className="text-xs uppercase tracking-widest text-muted-foreground font-medium">Slate ID</label>
                    <input
                      type="number"
                      value={slateJobId}
                      onChange={(e) => setSlateJobId(e.target.value)}
                      placeholder="Enter slate ID..."
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                      data-testid="input-slate-id"
                    />
                  </div>
                  <button
                    onClick={handleFetchTodaySlate}
                    disabled={fetchSlateStatus === "loading"}
                    className="inline-flex items-center justify-center rounded-md text-sm font-medium bg-secondary text-secondary-foreground hover:bg-secondary/80 h-9 px-4 whitespace-nowrap transition-colors disabled:opacity-50"
                    data-testid="button-fetch-today-slate"
                  >
                    {fetchSlateStatus === "loading" ? (
                      <><Activity className="h-3.5 w-3.5 animate-spin mr-2" /> Fetching...</>
                    ) : fetchSlateStatus === "success" ? (
                      <><CheckCircle2 className="h-3.5 w-3.5 mr-2" /> Today: #{slateJobId}</>
                    ) : (
                      <>Today's Slate</>
                    )}
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    onClick={handleLockSlate}
                    disabled={!slateJobId || lockStatus === "loading" || resolveStatus === "loading"}
                    className="inline-flex items-center justify-center rounded-md text-sm font-bold bg-primary text-primary-foreground hover:bg-primary/90 h-9 px-5 uppercase tracking-wider transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex-1"
                    data-testid="button-lock-slate"
                  >
                    {lockStatus === "loading" ? (
                      <><Activity className="h-3.5 w-3.5 animate-spin mr-2" /> Locking...</>
                    ) : lockStatus === "success" ? (
                      <><CheckCircle2 className="h-3.5 w-3.5 mr-2" /> Re-lock</>
                    ) : (
                      <><Lock className="h-3.5 w-3.5 mr-2" /> Lock Slate</>
                    )}
                  </button>
                  <button
                    onClick={handleResolveSlate}
                    disabled={!slateJobId || lockStatus === "loading" || resolveStatus === "loading"}
                    className="inline-flex items-center justify-center rounded-md text-sm font-bold bg-secondary text-secondary-foreground hover:bg-secondary/80 h-9 px-5 uppercase tracking-wider transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex-1"
                    data-testid="button-resolve-slate"
                  >
                    {resolveStatus === "loading" ? (
                      <><Activity className="h-3.5 w-3.5 animate-spin mr-2" /> Resolving...</>
                    ) : resolveStatus === "success" ? (
                      <><CheckCircle2 className="h-3.5 w-3.5 mr-2" /> Re-resolve</>
                    ) : (
                      <><Play className="h-3.5 w-3.5 mr-2" /> Resolve Slate</>
                    )}
                  </button>
                </div>

                {(lockStatus === "success" || resolveStatus === "success") && slateJobMessage && (
                  <div className="bg-primary/10 border border-primary/20 rounded-md p-3 text-xs text-primary flex items-start gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
                    <span>{slateJobMessage}</span>
                  </div>
                )}

                {(lockStatus === "error" || resolveStatus === "error" || fetchSlateStatus === "error") && slateJobMessage && (
                  <div className="bg-destructive/10 border border-destructive/20 rounded-md p-3 text-xs text-destructive flex items-start gap-2">
                    <AlertCircle className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
                    <span>{slateJobMessage}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Switch>
            <Route path="/" component={AdminSimulator} />
            <Route component={NotFound} />
          </Switch>
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
