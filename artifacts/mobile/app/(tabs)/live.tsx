import { Feather } from "@expo/vector-icons";
import {
  ApiError,
  getGetTodayLineupQueryKey,
  getGetTodaySlateQueryKey,
  getTodayLineup,
  getTodaySlate,
} from "@workspace/api-client-react";
import type { LineupWithPicks } from "@workspace/api-client-react";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import React, { useEffect, useRef } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import Colors from "@/constants/colors";
import { useUser } from "@/contexts/UserContext";

type StatInput = {
  pts: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
};

function computeFantasyScore(stats: StatInput): number {
  const { pts, reb, ast, stl, blk, tov } = stats;
  let score =
    pts * 1.0 +
    reb * 1.2 +
    ast * 1.5 +
    stl * 2.0 +
    blk * 2.0 +
    tov * -1.0;
  const doubleDoubles = [pts >= 10, reb >= 10, ast >= 10].filter(Boolean).length;
  if (doubleDoubles >= 2) score += 3;
  return Math.round(score * 100) / 100;
}

const POSITION_COLOR: Record<string, string> = {
  G: "#FF4D6D",
  F: "#2C2A6E",
  C: "#FFD166",
};

function PulsingDot() {
  const anim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(anim, {
          toValue: 0.2,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(anim, {
          toValue: 1,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    pulse.start();
    return () => pulse.stop();
  }, [anim]);

  return (
    <Animated.View
      style={[styles.liveDot, { opacity: anim }]}
    />
  );
}

function StatPill({
  label,
  value,
  highlight,
}: {
  label: string;
  value: number;
  highlight?: boolean;
}) {
  return (
    <View style={styles.statPill}>
      <Text style={[styles.statVal, highlight && { color: Colors.primary }]}>
        {value}
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function PickRow({
  pick,
  colors,
  isLive,
}: {
  pick: LineupWithPicks["picks"][number];
  colors: typeof Colors.light;
  isLive: boolean;
}) {
  const statLine = pick.statLine;
  const liveScore = statLine
    ? computeFantasyScore({
        pts: statLine.pts,
        reb: statLine.reb,
        ast: statLine.ast,
        stl: statLine.stl,
        blk: statLine.blk,
        tov: statLine.tov,
      })
    : null;

  const displayScore = liveScore ?? (pick.fantasyScore !== null && pick.fantasyScore !== undefined ? parseFloat(pick.fantasyScore) : null);

  const pos = pick.player?.position ?? "G";

  return (
    <View style={[styles.pickRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={[styles.posBadge, { backgroundColor: POSITION_COLOR[pos] ?? Colors.secondary }]}>
        <Text style={styles.posBadgeText}>{pos}</Text>
      </View>

      <View style={styles.pickInfo}>
        <Text style={[styles.pickName, { color: colors.text }]}>
          {pick.player?.name ?? "—"}
        </Text>
        <Text style={[styles.pickTeam, { color: colors.textSecondary }]}>
          {pick.player?.team}
        </Text>

        {statLine ? (
          <View style={styles.statsRow}>
            <StatPill label="PTS" value={statLine.pts} highlight={statLine.pts >= 10} />
            <StatPill label="REB" value={statLine.reb} highlight={statLine.reb >= 10} />
            <StatPill label="AST" value={statLine.ast} highlight={statLine.ast >= 10} />
            <StatPill label="STL" value={statLine.stl} />
            <StatPill label="BLK" value={statLine.blk} />
            <StatPill label="TOV" value={statLine.tov} />
          </View>
        ) : (
          <Text style={[styles.noStats, { color: colors.textSecondary }]}>
            {isLive ? "Stats pending..." : "No stats yet"}
          </Text>
        )}
      </View>

      <View style={styles.scoreCol}>
        <Text style={[styles.pickScore, { color: displayScore !== null ? Colors.primary : colors.textSecondary }]}>
          {displayScore !== null ? displayScore.toFixed(1) : "—"}
        </Text>
        <Text style={[styles.pickScoreLabel, { color: colors.textSecondary }]}>pts</Text>
      </View>
    </View>
  );
}

export default function LiveScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const colors = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();
  const topPadding = Platform.OS === "web" ? 67 : insets.top;
  const { user } = useUser();

  const { data: slate } = useQuery({
    queryKey: getGetTodaySlateQueryKey(),
    queryFn: async () => {
      try {
        return await getTodaySlate();
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }
    },
    retry: false,
    refetchInterval: 30_000,
  });

  const hasLiveGame = slate?.games.some((g) => g.status === "live") ?? false;
  const allFinal = slate?.games.length
    ? slate.games.every((g) => g.status === "final")
    : false;

  const {
    data: lineup,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: getGetTodayLineupQueryKey({ userId: user?.userId ?? 0 }),
    queryFn: async () => {
      try {
        return await getTodayLineup({ userId: user!.userId });
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }
    },
    enabled: !!user?.userId,
    retry: false,
    refetchInterval: hasLiveGame ? 30_000 : false,
  });

  const totalScore = lineup
    ? lineup.picks.reduce((sum, pick) => {
        if (pick.statLine) {
          return (
            sum +
            computeFantasyScore({
              pts: pick.statLine.pts,
              reb: pick.statLine.reb,
              ast: pick.statLine.ast,
              stl: pick.statLine.stl,
              blk: pick.statLine.blk,
              tov: pick.statLine.tov,
            })
          );
        }
        return sum + (pick.fantasyScore !== null && pick.fantasyScore !== undefined ? parseFloat(pick.fantasyScore) : 0);
      }, 0)
    : 0;

  const scoreBg = hasLiveGame ? Colors.primary : allFinal ? "#16A34A" : Colors.secondary;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingTop: topPadding + 16, paddingBottom: Platform.OS === "web" ? 34 : 100 }}
    >
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Live</Text>
          {hasLiveGame && (
            <View style={styles.liveIndicator}>
              <PulsingDot />
              <Text style={styles.liveText}>LIVE</Text>
            </View>
          )}
          {allFinal && (
            <View style={[styles.liveIndicator, { backgroundColor: "#16A34A" }]}>
              <Text style={styles.liveText}>FINAL</Text>
            </View>
          )}
        </View>
        <Text style={[styles.headerSub, { color: colors.textSecondary }]}>
          {hasLiveGame
            ? "Updating every 30 seconds"
            : allFinal
            ? "Game completed"
            : "Track your picks in real-time"}
        </Text>
      </View>

      <View style={[styles.scoreCard, { backgroundColor: scoreBg }]}>
        <Text style={styles.scoreLabel}>TODAY'S SCORE</Text>
        <Text style={styles.scoreValue}>{totalScore.toFixed(1)}</Text>
        <Text style={styles.scoreSub}>fantasy pts</Text>
      </View>

      {isLoading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </View>
      ) : isError ? (
        <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="wifi-off" size={36} color={colors.textSecondary} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Couldn't load lineup</Text>
          <TouchableOpacity onPress={() => refetch()} style={styles.retryButton}>
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : !lineup ? (
        <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="activity" size={40} color={colors.textSecondary} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>No picks yet</Text>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            Submit your lineup before tip-off to track your score here.
          </Text>
          <TouchableOpacity
            style={styles.ctaButton}
            onPress={() => router.push("/(tabs)/picks")}
          >
            <Text style={styles.ctaText}>Make Picks</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
              YOUR LINEUP
            </Text>
            {hasLiveGame && (
              <Text style={[styles.sectionHint, { color: colors.textSecondary }]}>
                Auto-refreshing
              </Text>
            )}
          </View>

          {lineup.picks.map((pick, i) => (
            <PickRow
              key={pick.id ?? i}
              pick={pick}
              colors={colors}
              isLive={hasLiveGame}
            />
          ))}

          {!hasLiveGame && !allFinal && (
            <View style={[styles.waitingCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name="clock" size={20} color={colors.textSecondary} />
              <Text style={[styles.waitingText, { color: colors.textSecondary }]}>
                Waiting for games to start. Stats will appear here once play begins.
              </Text>
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 20,
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  headerTitle: {
    fontSize: 28,
    fontFamily: "PlusJakartaSans_700Bold",
    letterSpacing: -0.5,
  },
  liveIndicator: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#FF4D6D",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 20,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#FFFFFF",
  },
  liveText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
  },
  headerSub: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  scoreCard: {
    marginHorizontal: 20,
    marginBottom: 20,
    borderRadius: 20,
    padding: 28,
    alignItems: "center",
  },
  scoreLabel: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1.5,
  },
  scoreValue: {
    color: "#FFFFFF",
    fontSize: 64,
    fontFamily: "PlusJakartaSans_700Bold",
    letterSpacing: -2,
    lineHeight: 72,
    marginTop: 4,
  },
  scoreSub: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1,
  },
  sectionHint: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  pickRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    marginHorizontal: 20,
    marginBottom: 10,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  posBadge: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  posBadgeText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  pickInfo: { flex: 1 },
  pickName: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  pickTeam: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
    marginBottom: 8,
  },
  statsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  statPill: {
    alignItems: "center",
    minWidth: 28,
  },
  statVal: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
    color: "#374151",
  },
  statLabel: {
    fontSize: 10,
    fontFamily: "Inter_500Medium",
    color: "#9CA3AF",
    letterSpacing: 0.3,
  },
  noStats: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    fontStyle: "italic",
  },
  scoreCol: {
    alignItems: "flex-end",
    justifyContent: "flex-start",
    paddingTop: 2,
    minWidth: 44,
  },
  pickScore: {
    fontSize: 20,
    fontFamily: "PlusJakartaSans_700Bold",
  },
  pickScoreLabel: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  waitingCard: {
    marginHorizontal: 20,
    marginTop: 6,
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  waitingText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
  },
  emptyCard: {
    marginHorizontal: 20,
    borderRadius: 16,
    borderWidth: 1,
    padding: 32,
    alignItems: "center",
    gap: 12,
    marginTop: 8,
  },
  emptyTitle: {
    fontSize: 18,
    fontFamily: "Inter_600SemiBold",
  },
  emptyText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
  },
  ctaButton: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
    marginTop: 4,
  },
  ctaText: {
    color: "#FFFFFF",
    fontFamily: "Inter_700Bold",
    fontSize: 15,
  },
  loadingWrap: {
    paddingTop: 40,
    alignItems: "center",
  },
  retryButton: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 4,
  },
  retryText: {
    color: "#FFFFFF",
    fontFamily: "Inter_600SemiBold",
    fontSize: 14,
  },
});
