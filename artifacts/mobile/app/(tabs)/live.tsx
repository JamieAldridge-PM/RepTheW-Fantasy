import { Feather } from "@expo/vector-icons";
import {
  ApiError,
  getGetTodayLineupQueryKey,
  getGetTodaySlateQueryKey,
  getGetLiveOpponentsQueryKey,
  getGetLiveMatchupQueryKey,
  getTodayLineup,
  getTodaySlate,
  getLiveOpponents,
  getLiveMatchup,
} from "@workspace/api-client-react";
import type { LineupWithPicks, LiveMatchupPick } from "@workspace/api-client-react";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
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

function MatchupPickRow({
  pick,
  colors,
  isLive,
  align,
}: {
  pick: LiveMatchupPick;
  colors: typeof Colors.light;
  isLive: boolean;
  align: "left" | "right";
}) {
  const statLine = pick.statLine;
  const displayScore = pick.liveScore !== null && pick.liveScore !== undefined
    ? pick.liveScore
    : pick.fantasyScore !== null && pick.fantasyScore !== undefined
    ? parseFloat(pick.fantasyScore)
    : null;

  const pos = pick.player?.position ?? "G";
  const isRight = align === "right";

  return (
    <View style={[
      styles.matchupPickRow,
      { backgroundColor: colors.card, borderColor: colors.border },
      isRight && styles.matchupPickRowRight,
    ]}>
      {!isRight && (
        <View style={[styles.posBadge, { backgroundColor: POSITION_COLOR[pos] ?? Colors.secondary }]}>
          <Text style={styles.posBadgeText}>{pos}</Text>
        </View>
      )}

      <View style={[styles.matchupPickInfo, isRight && { alignItems: "flex-end" }]}>
        <Text style={[styles.matchupPickName, { color: colors.text }]} numberOfLines={1}>
          {pick.player?.name ?? "—"}
        </Text>
        <Text style={[styles.pickTeam, { color: colors.textSecondary }]} numberOfLines={1}>
          {pick.player?.team}
        </Text>
        {statLine ? (
          <View style={[styles.statsRow, isRight && { flexDirection: "row-reverse" }]}>
            <StatPill label="PTS" value={statLine.pts} highlight={statLine.pts >= 10} />
            <StatPill label="REB" value={statLine.reb} highlight={statLine.reb >= 10} />
            <StatPill label="AST" value={statLine.ast} highlight={statLine.ast >= 10} />
          </View>
        ) : (
          <Text style={[styles.noStats, { color: colors.textSecondary }]}>
            {isLive ? "Pending..." : "No stats"}
          </Text>
        )}
      </View>

      <View style={[styles.matchupScoreCol, isRight && { alignItems: "flex-start" }]}>
        <Text style={[styles.matchupPickScore, { color: displayScore !== null ? Colors.primary : colors.textSecondary }]}>
          {displayScore !== null ? displayScore.toFixed(1) : "—"}
        </Text>
      </View>

      {isRight && (
        <View style={[styles.posBadge, { backgroundColor: POSITION_COLOR[pos] ?? Colors.secondary }]}>
          <Text style={styles.posBadgeText}>{pos}</Text>
        </View>
      )}
    </View>
  );
}

function WinProbabilityBar({
  myWinPct,
  opponentWinPct,
}: {
  myWinPct: number;
  opponentWinPct: number;
}) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(anim, {
      toValue: myWinPct / 100,
      duration: 800,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [myWinPct, anim]);

  const barWidth = anim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0%", "100%"],
  });

  const leading = myWinPct > opponentWinPct;

  return (
    <View style={styles.winProbSection}>
      <View style={styles.winProbLabels}>
        <Text style={[styles.winProbPct, { color: leading ? Colors.primary : "#9CA3AF" }]}>
          {myWinPct}%
        </Text>
        <Text style={styles.winProbDivider}>Win Probability</Text>
        <Text style={[styles.winProbPct, { color: !leading ? "#FF4D6D" : "#9CA3AF" }]}>
          {opponentWinPct}%
        </Text>
      </View>
      <View style={styles.winProbTrack}>
        <Animated.View
          style={[
            styles.winProbFill,
            {
              width: barWidth,
              backgroundColor: leading ? Colors.primary : "#FF4D6D",
            },
          ]}
        />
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
  const [selectedOpponentId, setSelectedOpponentId] = useState<number | null>(null);
  const [showOpponentPicker, setShowOpponentPicker] = useState(false);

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

  const { data: opponents } = useQuery({
    queryKey: getGetLiveOpponentsQueryKey({ userId: user?.userId ?? 0 }),
    queryFn: async () => {
      try {
        return await getLiveOpponents({ userId: user!.userId });
      } catch {
        return [];
      }
    },
    enabled: !!user?.userId,
    retry: false,
    refetchInterval: hasLiveGame ? 30_000 : false,
  });

  const defaultOpponentId = opponents && opponents.length > 0 ? opponents[0].userId : null;

  useEffect(() => {
    if (selectedOpponentId !== null && opponents && opponents.length > 0) {
      const stillExists = opponents.some((o) => o.userId === selectedOpponentId);
      if (!stillExists) {
        setSelectedOpponentId(null);
      }
    }
  }, [opponents, selectedOpponentId]);

  const activeOpponentId = selectedOpponentId ?? defaultOpponentId;

  const { data: matchup } = useQuery({
    queryKey: getGetLiveMatchupQueryKey({
      userId: user?.userId ?? 0,
      opponentId: activeOpponentId ?? 0,
    }),
    queryFn: async () => {
      try {
        return await getLiveMatchup({
          userId: user!.userId,
          opponentId: activeOpponentId!,
        });
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }
    },
    enabled: !!user?.userId && activeOpponentId !== null,
    retry: false,
    refetchInterval: hasLiveGame ? 30_000 : false,
  });

  const activeOpponent = opponents?.find((o) => o.userId === activeOpponentId);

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

  const hasMatchup = activeOpponentId !== null && opponents && opponents.length > 0;
  const scoreBg = hasLiveGame ? Colors.primary : allFinal ? "#16A34A" : Colors.secondary;

  const renderOpponentPicker = () => {
    if (!opponents || opponents.length === 0) return null;

    return (
      <View style={styles.opponentPickerWrap}>
        <TouchableOpacity
          style={[styles.opponentPickerBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={() => setShowOpponentPicker(!showOpponentPicker)}
        >
          <Feather name="users" size={14} color={colors.textSecondary} />
          <Text style={[styles.opponentPickerText, { color: colors.text }]} numberOfLines={1}>
            vs {activeOpponent?.username ?? "Select opponent"}
          </Text>
          <Feather name={showOpponentPicker ? "chevron-up" : "chevron-down"} size={14} color={colors.textSecondary} />
        </TouchableOpacity>

        {showOpponentPicker && (
          <View style={[styles.opponentDropdown, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {opponents.map((opp) => (
              <TouchableOpacity
                key={opp.userId}
                style={[
                  styles.opponentDropdownItem,
                  opp.userId === activeOpponentId && { backgroundColor: Colors.primary + "15" },
                  { borderBottomColor: colors.border },
                ]}
                onPress={() => {
                  setSelectedOpponentId(opp.userId);
                  setShowOpponentPicker(false);
                }}
              >
                <Text style={[styles.opponentDropdownName, { color: opp.userId === activeOpponentId ? Colors.primary : colors.text }]}>
                  {opp.username}
                </Text>
                <Text style={[styles.opponentDropdownScore, { color: colors.textSecondary }]}>
                  {opp.currentScore.toFixed(1)} pts
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>
    );
  };

  const renderMatchupScorecard = () => {
    if (!hasMatchup || !matchup) return null;

    return (
      <View style={[styles.matchupCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.matchupScoreRow}>
          <View style={styles.matchupScoreBlock}>
            <Text style={[styles.matchupScoreLabel, { color: colors.textSecondary }]}>YOU</Text>
            <Text style={[styles.matchupScoreValue, { color: Colors.primary }]}>
              {matchup.myScore.toFixed(1)}
            </Text>
          </View>

          <View style={styles.matchupVsBlock}>
            <Text style={[styles.matchupVsText, { color: colors.textSecondary }]}>VS</Text>
          </View>

          <View style={styles.matchupScoreBlock}>
            <Text style={[styles.matchupScoreLabel, { color: colors.textSecondary }]}>
              {activeOpponent?.username?.toUpperCase() ?? "OPP"}
            </Text>
            <Text style={[styles.matchupScoreValue, { color: "#FF4D6D" }]}>
              {matchup.opponentScore.toFixed(1)}
            </Text>
          </View>
        </View>

        <WinProbabilityBar
          myWinPct={matchup.myWinPct}
          opponentWinPct={matchup.opponentWinPct}
        />

        {hasLiveGame && (
          <Text style={[styles.matchupRefreshNote, { color: colors.textSecondary }]}>
            Updates every 30 seconds
          </Text>
        )}
      </View>
    );
  };

  const renderDualLineups = () => {
    if (!hasMatchup || !matchup) return null;

    return (
      <View style={styles.dualLineupSection}>
        <View style={styles.dualLineupHeader}>
          <Text style={[styles.dualLineupHeading, { color: Colors.primary }]}>You</Text>
          <Text style={[styles.dualLineupHeading, { color: "#FF4D6D" }]}>
            {activeOpponent?.username ?? "Opponent"}
          </Text>
        </View>

        {matchup.myPicks.length > 0 && (
          <View>
            {matchup.myPicks.map((myPick, i) => {
              const oppPick = matchup.opponentPicks[i];
              return (
                <View key={myPick.id ?? i} style={styles.dualPickRow}>
                  <View style={styles.dualPickSide}>
                    <MatchupPickRow pick={myPick} colors={colors} isLive={hasLiveGame} align="left" />
                  </View>
                  <View style={[styles.dualPickDivider, { backgroundColor: colors.border }]} />
                  <View style={styles.dualPickSide}>
                    {matchup.locked && oppPick ? (
                      <MatchupPickRow pick={oppPick} colors={colors} isLive={hasLiveGame} align="right" />
                    ) : (
                      <View style={[styles.hiddenPickCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                        <Feather name="lock" size={14} color={colors.textSecondary} />
                        <Text style={[styles.hiddenPickText, { color: colors.textSecondary }]}>
                          {matchup.hasOpponentLineup ? "Locks at tip-off" : "No lineup"}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>
    );
  };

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

      {renderOpponentPicker()}

      {hasMatchup ? (
        <>
          {renderMatchupScorecard()}
          {renderDualLineups()}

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
          ) : null}
        </>
      ) : (
        <>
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

          {!lineup && (
            <View style={[styles.noLeaguePrompt, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name="users" size={24} color={colors.textSecondary} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.noLeagueTitle, { color: colors.text }]}>Play head-to-head</Text>
                <Text style={[styles.noLeagueText, { color: colors.textSecondary }]}>
                  Join or create a league so you can compete against friends live.
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.noLeagueBtn, { backgroundColor: Colors.primary }]}
                onPress={() => router.push("/(tabs)/leaderboard")}
              >
                <Text style={styles.noLeagueBtnText}>Join / Create</Text>
              </TouchableOpacity>
            </View>
          )}
        </>
      )}

      {opponents !== undefined && opponents.length === 0 && !hasMatchup && lineup && (
        <View style={[styles.noLeaguePrompt, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="users" size={24} color={colors.textSecondary} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.noLeagueTitle, { color: colors.text }]}>No opponents today</Text>
            <Text style={[styles.noLeagueText, { color: colors.textSecondary }]}>
              Invite friends to your league or join one to enable head-to-head matchups.
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.noLeagueBtn, { backgroundColor: Colors.primary }]}
            onPress={() => router.push("/(tabs)/leaderboard")}
          >
            <Text style={styles.noLeagueBtnText}>Leagues</Text>
          </TouchableOpacity>
        </View>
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
  opponentPickerWrap: {
    paddingHorizontal: 20,
    marginBottom: 14,
    zIndex: 10,
  },
  opponentPickerBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  opponentPickerText: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  opponentDropdown: {
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 4,
    overflow: "hidden",
  },
  opponentDropdownItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  opponentDropdownName: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  opponentDropdownScore: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
  },
  matchupCard: {
    marginHorizontal: 20,
    marginBottom: 16,
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
  },
  matchupScoreRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  matchupScoreBlock: {
    alignItems: "center",
    flex: 1,
  },
  matchupScoreLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1,
    marginBottom: 4,
  },
  matchupScoreValue: {
    fontSize: 48,
    fontFamily: "PlusJakartaSans_700Bold",
    letterSpacing: -1,
    lineHeight: 56,
  },
  matchupVsBlock: {
    paddingHorizontal: 12,
  },
  matchupVsText: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1,
  },
  winProbSection: {
    marginTop: 4,
  },
  winProbLabels: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  winProbPct: {
    fontSize: 18,
    fontFamily: "PlusJakartaSans_700Bold",
  },
  winProbDivider: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    color: "#9CA3AF",
    letterSpacing: 0.5,
  },
  winProbTrack: {
    height: 10,
    backgroundColor: "#FF4D6D30",
    borderRadius: 5,
    overflow: "hidden",
  },
  winProbFill: {
    height: "100%",
    borderRadius: 5,
  },
  matchupRefreshNote: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    marginTop: 10,
  },
  dualLineupSection: {
    marginHorizontal: 20,
    marginBottom: 16,
  },
  dualLineupHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  dualLineupHeading: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
    flex: 1,
    textAlign: "left",
  },
  dualPickRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 8,
    alignItems: "stretch",
  },
  dualPickSide: {
    flex: 1,
  },
  dualPickDivider: {
    width: 1,
    alignSelf: "stretch",
  },
  matchupPickRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
  },
  matchupPickRowRight: {
    flexDirection: "row-reverse",
  },
  matchupPickInfo: {
    flex: 1,
  },
  matchupPickName: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  matchupScoreCol: {
    alignItems: "flex-end",
    justifyContent: "flex-start",
    minWidth: 36,
  },
  matchupPickScore: {
    fontSize: 16,
    fontFamily: "PlusJakartaSans_700Bold",
  },
  hiddenPickCard: {
    flex: 1,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    minHeight: 60,
  },
  hiddenPickText: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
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
  noLeaguePrompt: {
    marginHorizontal: 20,
    marginTop: 16,
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  noLeagueTitle: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    marginBottom: 2,
  },
  noLeagueText: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    lineHeight: 16,
  },
  noLeagueBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  noLeagueBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
});
