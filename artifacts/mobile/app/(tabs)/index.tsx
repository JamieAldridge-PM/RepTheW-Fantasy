import { Feather } from "@expo/vector-icons";
import { ApiError, getTodaySlate, getGetTodaySlateQueryKey } from "@workspace/api-client-react";
import type { SlateWithGames } from "@workspace/api-client-react";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import React from "react";
import {
  ActivityIndicator,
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

const FULL_TEAM: Record<string, string> = {
  ATL: "Atlanta Dream",
  CHI: "Chicago Sky",
  CON: "Connecticut Sun",
  DAL: "Dallas Wings",
  IND: "Indiana Fever",
  LV: "Las Vegas Aces",
  LA: "LA Sparks",
  MIN: "Minnesota Lynx",
  NY: "New York Liberty",
  PHX: "Phoenix Mercury",
  SEA: "Seattle Storm",
  WAS: "Washington Mystics",
};

function formatTipOff(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function GameCard({ game, colors }: { game: SlateWithGames["games"][number]; colors: typeof Colors.light }) {
  const tipOff = formatTipOff(game.tipOffAt);
  const isLive = game.status === "live";
  const isFinal = game.status === "final";

  return (
    <View style={[styles.gameCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.gameTeams}>
        <View style={styles.teamSide}>
          <Text style={[styles.teamAbbr, { color: colors.text }]}>{game.awayTeam}</Text>
          <Text style={[styles.teamName, { color: colors.textSecondary }]} numberOfLines={1}>
            {FULL_TEAM[game.awayTeam] ?? game.awayTeam}
          </Text>
        </View>
        <View style={styles.vsDivider}>
          {isLive ? (
            <View style={styles.livePill}>
              <View style={styles.liveDot} />
              <Text style={styles.liveLabel}>LIVE</Text>
            </View>
          ) : isFinal ? (
            <Text style={[styles.vsText, { color: colors.textSecondary }]}>FINAL</Text>
          ) : (
            <Text style={[styles.vsText, { color: colors.textSecondary }]}>{tipOff}</Text>
          )}
        </View>
        <View style={[styles.teamSide, styles.teamSideRight]}>
          <Text style={[styles.teamAbbr, { color: colors.text }]}>{game.homeTeam}</Text>
          <Text style={[styles.teamName, { color: colors.textSecondary }]} numberOfLines={1}>
            {FULL_TEAM[game.homeTeam] ?? game.homeTeam}
          </Text>
        </View>
      </View>
      <View style={[styles.gameFooter, { borderTopColor: colors.border }]}>
        <Feather name="map-pin" size={12} color={colors.textSecondary} />
        <Text style={[styles.gameFooterText, { color: colors.textSecondary }]}>
          {isFinal ? "Game over" : isLive ? "In progress" : `Tip-off at ${tipOff}`}
        </Text>
      </View>
    </View>
  );
}

export default function HomeScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const colors = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();
  const topPadding = Platform.OS === "web" ? 67 : insets.top;
  const { user } = useUser();

  const { data: slate, isLoading, isError, refetch } = useQuery({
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
  });

  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingTop: topPadding + 16, paddingBottom: Platform.OS === "web" ? 34 : 100 }}
    >
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <View>
            <Text style={[styles.headerTitle, { color: colors.text }]}>Today</Text>
            <Text style={[styles.headerSub, { color: colors.textSecondary }]}>{today}</Text>
          </View>
          <View style={[styles.greetingBadge, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.greetingText, { color: colors.textSecondary }]}>👋 {user?.username}</Text>
          </View>
        </View>
      </View>

      {isLoading ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </View>
      ) : isError || !slate ? (
        <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="wifi-off" size={36} color={colors.textSecondary} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Couldn't load games</Text>
          <TouchableOpacity onPress={() => refetch()} style={styles.retryButton}>
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : slate.games.length === 0 ? (
        <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="calendar" size={40} color={colors.textSecondary} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>No games today</Text>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            Check back on game days. The WNBA season kicks off soon.
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
              {slate.games.length} GAME{slate.games.length !== 1 ? "S" : ""} ON THE SLATE
            </Text>
          </View>

          {slate.games.map((game) => (
            <GameCard key={game.id} game={game} colors={colors} />
          ))}

          <TouchableOpacity
            style={styles.picksCta}
            onPress={() => router.push("/(tabs)/picks")}
            activeOpacity={0.87}
          >
            <View style={styles.picksCtaInner}>
              <View>
                <Text style={styles.picksCtaTitle}>Build Your Lineup</Text>
                <Text style={styles.picksCtaSub}>Pick 5 players · Lock before tip-off</Text>
              </View>
              <Feather name="arrow-right" size={20} color="#FFFFFF" />
            </View>
          </TouchableOpacity>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  headerTitle: {
    fontSize: 28,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.5,
  },
  headerSub: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  greetingBadge: {
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginTop: 4,
  },
  greetingText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  sectionHeader: {
    paddingHorizontal: 20,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1,
  },
  gameCard: {
    marginHorizontal: 20,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 14,
    overflow: "hidden",
  },
  gameTeams: {
    flexDirection: "row",
    alignItems: "center",
    padding: 20,
    gap: 8,
  },
  teamSide: {
    flex: 1,
    alignItems: "flex-start",
    gap: 4,
  },
  teamSideRight: {
    alignItems: "flex-end",
  },
  teamAbbr: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.5,
  },
  teamName: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  vsDivider: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 60,
  },
  vsText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.5,
  },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#EF4444",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 20,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#FFFFFF",
  },
  liveLabel: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
  },
  gameFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  gameFooterText: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  picksCta: {
    marginHorizontal: 20,
    marginTop: 8,
    backgroundColor: Colors.primary,
    borderRadius: 16,
    overflow: "hidden",
  },
  picksCtaInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 20,
  },
  picksCtaTitle: {
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_700Bold",
  },
  picksCtaSub: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  emptyCard: {
    marginHorizontal: 20,
    borderRadius: 16,
    borderWidth: 1,
    padding: 32,
    alignItems: "center",
    gap: 12,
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
  loadingWrap: {
    paddingTop: 80,
    alignItems: "center",
  },
  retryButton: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
  },
  retryText: {
    color: "#FFFFFF",
    fontFamily: "Inter_600SemiBold",
    fontSize: 14,
  },
});
