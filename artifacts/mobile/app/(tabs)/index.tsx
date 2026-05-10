import { Feather } from "@expo/vector-icons";
import {
  ApiError,
  getTodaySlate,
  getGetTodaySlateQueryKey,
  getTodayLineup,
  getGetTodayLineupQueryKey,
  useGetMyLeagues,
  useGetLeagueCurrentMatchup,
} from "@workspace/api-client-react";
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
import { useLockCountdown } from "@/hooks/useLockCountdown";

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

function GameCard({
  game,
  colors,
  onPress,
}: {
  game: SlateWithGames["games"][number];
  colors: typeof Colors.light;
  onPress: () => void;
}) {
  const tipOff = formatTipOff(game.tipOffAt);
  const isLive = game.status === "live";
  const isFinal = game.status === "final";

  return (
    <TouchableOpacity
      style={[styles.gameCard, { backgroundColor: colors.card, borderColor: colors.border }]}
      onPress={onPress}
      activeOpacity={0.8}
    >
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
        {!isFinal && !isLive && (
          <View style={styles.gameFooterRight}>
            <Text style={[styles.pickHint, { color: Colors.primary }]}>Pick players →</Text>
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
}

export default function HomeScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const colors = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();
  const topPadding = Platform.OS === "web" ? 67 : insets.top;
  const { user } = useUser();

  const { data: myLeagues } = useGetMyLeagues(
    { userId: user?.userId ?? 0 },
    { query: { enabled: !!user } }
  );
  const firstLeagueId = myLeagues && myLeagues.length > 0 ? myLeagues[0].id : null;

  const { data: slate, isLoading: slateLoading, isError, refetch } = useQuery({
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

  const { data: existingLineup } = useQuery({
    queryKey: getGetTodayLineupQueryKey({ userId: user?.userId ?? 0 }),
    queryFn: async () => {
      try {
        return await getTodayLineup({ userId: user!.userId });
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }
    },
    enabled: !!user?.userId && !!slate,
    retry: false,
  });

  const tipOffTimes = slate?.games.map((g) => g.tipOffAt) ?? [];

  const { isLocked, label: countdownLabel } = useLockCountdown(tipOffTimes);

  const hasPicked = !!existingLineup;
  const hasLiveGame = slate?.games.some((g) => g.status === "live") ?? false;
  const hasActiveSlateTodayForMatchup = (slate?.games.length ?? 0) > 0;

  const { data: homeMatchup } = useGetLeagueCurrentMatchup(
    firstLeagueId ?? 0,
    {
      query: {
        enabled: !!user && firstLeagueId !== null && hasActiveSlateTodayForMatchup,
        refetchInterval: hasLiveGame ? 30_000 : false,
      },
    }
  );

  const totalScoreDisplay =
    existingLineup?.totalScore != null && (hasLiveGame || slate?.games.some((g) => g.status === "final"))
      ? parseFloat(existingLineup.totalScore).toFixed(1)
      : null;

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

      {slateLoading ? (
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
          {hasPicked ? (
            <TouchableOpacity
              style={[styles.pickStatusBanner, { backgroundColor: hasLiveGame ? Colors.primary : "#16A34A" }]}
              onPress={() => router.push("/(tabs)/live")}
              activeOpacity={0.85}
            >
              <Feather name={hasLiveGame ? "activity" : "check-circle"} size={18} color="#FFFFFF" />
              <View style={styles.pickStatusText}>
                <Text style={styles.pickStatusTitle}>
                  {hasLiveGame ? "Game in progress!" : "You're in the game!"}
                </Text>
                <Text style={styles.pickStatusSub}>
                  {totalScoreDisplay !== null
                    ? `Score: ${totalScoreDisplay} pts · Tap to see live tracker`
                    : "Your lineup is locked · Tap to track your score"}
                </Text>
              </View>
              <Feather name="arrow-right" size={16} color="rgba(255,255,255,0.8)" />
            </TouchableOpacity>
          ) : (
            <View style={[styles.pickStatusBanner, { backgroundColor: isLocked ? colors.card : Colors.primary }]}>
              {isLocked ? (
                <>
                  <Feather name="lock" size={18} color={colors.textSecondary} />
                  <View style={styles.pickStatusText}>
                    <Text style={[styles.pickStatusTitle, { color: colors.text }]}>Picks are locked</Text>
                    <Text style={[styles.pickStatusSub, { color: colors.textSecondary }]}>
                      Games are already underway. Pick again next game day.
                    </Text>
                  </View>
                </>
              ) : (
                <>
                  <Feather name="clock" size={18} color="#FFFFFF" />
                  <View style={styles.pickStatusText}>
                    <Text style={styles.pickStatusTitle}>
                      {countdownLabel || "Pick your 3 players"}
                    </Text>
                    <Text style={styles.pickStatusSub}>Select 3 players before tip-off</Text>
                  </View>
                  <TouchableOpacity onPress={() => router.push("/(tabs)/picks")} style={styles.pickNowBtn}>
                    <Text style={styles.pickNowText}>Pick Now</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          )}

          {homeMatchup && homeMatchup.state !== "no_matchup" && firstLeagueId && (() => {
            const matchup = homeMatchup;
            const state = matchup.state;
            const opponent = matchup.opponent;
            const myScore = matchup.myScore;
            const oppScore = matchup.opponentScore;
            const result = matchup.result;

            let resultLabel = "";
            let resultColor = colors.textSecondary;
            if (result === "win") { resultLabel = "WIN"; resultColor = "#22C55E"; }
            else if (result === "loss") { resultLabel = "LOSS"; resultColor = "#EF4444"; }
            else if (result === "bye") { resultLabel = "BYE"; resultColor = colors.textSecondary; }
            else if (result === "forfeit_win") { resultLabel = "W (Forfeit)"; resultColor = Colors.primary; }
            else if (result === "double_no_show") { resultLabel = "No Show"; resultColor = "#F59E0B"; }

            const isBye = state === "bye" || result === "bye";
            const isNotEntered = state === "not_entered";
            const isEntering = state === "entering";
            const showDash = isNotEntered || isEntering || myScore == null;

            const isLiveNow = state === "live";
            const hasLiveScores = isLiveNow && myScore != null && oppScore != null;
            const iAmWinningNow = hasLiveScores && myScore! > oppScore!;
            const isTiedNow = hasLiveScores && myScore! === oppScore!;
            const iAmLosingNow = hasLiveScores && myScore! < oppScore!;

            return (
              <TouchableOpacity
                style={[styles.homeMatchupCard, { backgroundColor: colors.card, borderColor: state === "live" && matchup.slateIsLive ? Colors.primary + "50" : colors.border, borderWidth: state === "live" && matchup.slateIsLive ? 1.5 : 1 }]}
                onPress={() => router.push({ pathname: "/(tabs)/leaderboard", params: { tab: "leagues" } })}
                activeOpacity={0.85}
              >
                <View style={styles.homeMatchupHeader}>
                  <View style={styles.homeMatchupLeagueRow}>
                    <Feather name="award" size={12} color={colors.textSecondary} />
                    <Text style={[styles.homeMatchupLeagueName, { color: colors.textSecondary }]} numberOfLines={1}>
                      {myLeagues?.[0]?.name ?? "League"}
                    </Text>
                  </View>
                  {isNotEntered ? (
                    <View style={[styles.homeMatchupBadge, { backgroundColor: "#F59E0B20" }]}>
                      <Text style={[styles.homeMatchupBadgeText, { color: "#F59E0B" }]}>Not Entered</Text>
                    </View>
                  ) : resultLabel ? (
                    <View style={[styles.homeMatchupBadge, { backgroundColor: resultColor + "20" }]}>
                      <Text style={[styles.homeMatchupBadgeText, { color: resultColor }]}>{resultLabel}</Text>
                    </View>
                  ) : state === "live" && matchup.slateIsLive ? (
                    <View style={[styles.homeMatchupBadge, { backgroundColor: "#FF4D6D20" }]}>
                      <View style={styles.homeMatchupLiveDot} />
                      <Text style={[styles.homeMatchupBadgeText, { color: "#FF4D6D" }]}>LIVE</Text>
                    </View>
                  ) : isBye ? (
                    <View style={[styles.homeMatchupBadge, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 }]}>
                      <Text style={[styles.homeMatchupBadgeText, { color: colors.textSecondary }]}>BYE</Text>
                    </View>
                  ) : (
                    <Feather name="chevron-right" size={14} color={colors.textSecondary} />
                  )}
                </View>

                {isBye ? (
                  <Text style={[styles.homeMatchupByeText, { color: colors.textSecondary }]}>
                    Bye this round — record unaffected
                  </Text>
                ) : (
                  <View style={styles.homeMatchupScoreRow}>
                    <View style={styles.homeMatchupSide}>
                      <Text style={[styles.homeMatchupLabel, { color: Colors.primary }]}>You</Text>
                      <Text style={[styles.homeMatchupScore, {
                        color: state === "final" && result === "win" ? "#22C55E"
                          : iAmWinningNow ? "#22C55E"
                          : iAmLosingNow ? "#EF4444"
                          : state === "live" ? Colors.primary
                          : colors.text,
                      }]}>
                        {showDash ? "—" : myScore!.toFixed(1)}
                      </Text>
                      {hasLiveScores && (
                        <Text style={[styles.homeMatchupStatusLabel, {
                          color: iAmWinningNow ? "#22C55E" : iAmLosingNow ? "#EF4444" : colors.textSecondary,
                        }]}>
                          {iAmWinningNow ? "WINNING" : isTiedNow ? "TIED" : "LOSING"}
                        </Text>
                      )}
                    </View>
                    <Text style={[styles.homeMatchupVs, { color: colors.textSecondary }]}>VS</Text>
                    <View style={[styles.homeMatchupSide, { alignItems: "flex-end" }]}>
                      <Text style={[styles.homeMatchupLabel, { color: colors.text }]} numberOfLines={1}>{opponent?.username ?? "Opp"}</Text>
                      <Text style={[styles.homeMatchupScore, {
                        color: state === "final" && result === "loss" ? "#EF4444"
                          : iAmLosingNow ? "#22C55E"
                          : iAmWinningNow ? "#EF4444"
                          : colors.text,
                      }]}>
                        {showDash || oppScore == null ? "—" : oppScore.toFixed(1)}
                      </Text>
                      {hasLiveScores && (
                        <Text style={[styles.homeMatchupStatusLabel, {
                          color: iAmLosingNow ? "#22C55E" : iAmWinningNow ? "#EF4444" : colors.textSecondary,
                          textAlign: "right",
                        }]}>
                          {iAmLosingNow ? "WINNING" : isTiedNow ? "TIED" : "LOSING"}
                        </Text>
                      )}
                    </View>
                  </View>
                )}
              </TouchableOpacity>
            );
          })()}

          {(() => {
            const optedIn = user?.globalOptIn ?? true;
            const poolLabel = !optedIn
              ? "Not in global pool"
              : hasPicked
              ? "In global pool"
              : "Submit a lineup to enter the global pool";
            const poolIcon = !optedIn ? "x-circle" : hasPicked ? "check-circle" : "clock";
            const poolColor = !optedIn
              ? colors.textSecondary
              : hasPicked
              ? "#22C55E"
              : colors.textSecondary;
            return (
              <TouchableOpacity
                style={[styles.poolBadge, { backgroundColor: colors.card, borderColor: colors.border }]}
                onPress={() => !optedIn && router.push("/(tabs)/profile")}
                activeOpacity={optedIn ? 1 : 0.7}
              >
                <Feather name={poolIcon} size={13} color={poolColor} />
                <Text style={[styles.poolBadgeText, { color: poolColor }]}>{poolLabel}</Text>
                {!optedIn && (
                  <Text style={[styles.poolBadgeAction, { color: Colors.primary }]}>Tap to join →</Text>
                )}
              </TouchableOpacity>
            );
          })()}

          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
              {slate.games.length} GAME{slate.games.length !== 1 ? "S" : ""} ON THE SLATE
            </Text>
          </View>

          {slate.games.map((game) => (
            <GameCard
              key={game.id}
              game={game}
              colors={colors}
              onPress={() => router.push("/(tabs)/picks")}
            />
          ))}

          {!hasPicked && !isLocked && (
            <TouchableOpacity
              style={styles.picksCta}
              onPress={() => router.push("/(tabs)/picks")}
              activeOpacity={0.87}
            >
              <View style={styles.picksCtaInner}>
                <View>
                  <Text style={styles.picksCtaTitle}>Build Your Lineup</Text>
                  <Text style={styles.picksCtaSub}>Pick 3 players · Lock before tip-off</Text>
                </View>
                <Feather name="arrow-right" size={20} color="#FFFFFF" />
              </View>
            </TouchableOpacity>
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
    marginBottom: 20,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  headerTitle: {
    fontSize: 28,
    fontFamily: "PlusJakartaSans_700Bold",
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
  pickStatusBanner: {
    marginHorizontal: 20,
    marginBottom: 20,
    borderRadius: 14,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  pickStatusText: { flex: 1 },
  pickStatusTitle: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "PlusJakartaSans_700Bold",
  },
  pickStatusSub: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  pickNowBtn: {
    backgroundColor: "rgba(255,255,255,0.25)",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  pickNowText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "PlusJakartaSans_700Bold",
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
    fontFamily: "PlusJakartaSans_700Bold",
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
    backgroundColor: "#FF4D6D",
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
    flex: 1,
  },
  gameFooterRight: {
    marginLeft: "auto",
  },
  pickHint: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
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
    fontFamily: "PlusJakartaSans_700Bold",
  },
  picksCtaSub: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  homeMatchupCard: {
    marginHorizontal: 20,
    marginBottom: 16,
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  homeMatchupHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  homeMatchupLeagueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flex: 1,
  },
  homeMatchupLeagueName: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    flex: 1,
  },
  homeMatchupBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  homeMatchupBadgeText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.3,
  },
  homeMatchupLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#FF4D6D",
  },
  homeMatchupByeText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
  },
  homeMatchupScoreRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  homeMatchupSide: {
    flex: 1,
    gap: 1,
  },
  homeMatchupLabel: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  homeMatchupScore: {
    fontSize: 22,
    fontFamily: "PlusJakartaSans_700Bold",
    letterSpacing: -0.5,
  },
  homeMatchupVs: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    marginHorizontal: 8,
  },
  homeMatchupStatusLabel: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.4,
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
    fontFamily: "PlusJakartaSans_700Bold",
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
  poolBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginHorizontal: 20,
    marginBottom: 16,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  poolBadgeText: {
    flex: 1,
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  poolBadgeAction: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
});
