import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  useColorScheme,
  Platform,
  Modal,
  TextInput,
  Alert,
  Share,
  ActivityIndicator,
  RefreshControl,
  KeyboardAvoidingView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useRouter, useLocalSearchParams } from "expo-router";
import Colors from "@/constants/colors";
import { useUser } from "@/contexts/UserContext";
import {
  useGetGlobalLeaderboard,
  useGetMyLeagues,
  useGetLeagueLeaderboard,
  useGetLeague,
  useGetLeagueDayPicks,
  useGetLeagueCurrentMatchup,
  useGetLeagueStandings,
  useGetLeagueResults,
  useCreateLeague,
  useJoinLeague,
  useRemoveLeagueMember,
  useApproveLeagueMember,
  useGetFuturesMarkets,
} from "@workspace/api-client-react";
import type { FuturesMarketSummary, LeagueCurrentMatchup, LeagueStanding, LeagueH2HResult } from "@workspace/api-client-react";
import { MiniSparkline } from "@/components/MiniSparkline";

type MainTab = "global" | "leagues" | "futures";

export default function LeaderboardScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const colors = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();
  const { user } = useUser();
  const router = useRouter();
  const { tab: tabParam } = useLocalSearchParams<{ tab?: string }>();
  const [activeTab, setActiveTab] = useState<MainTab>((tabParam as MainTab) ?? "global");
  const [selectedLeagueId, setSelectedLeagueId] = useState<number | null>(null);
  const [selectedOpponentId, setSelectedOpponentId] = useState<number | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [leagueName, setLeagueName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [matchupExpanded, setMatchupExpanded] = useState(false);

  React.useEffect(() => {
    setMatchupExpanded(false);
  }, [selectedLeagueId]);

  const topPadding = Platform.OS === "web" ? 67 : insets.top;

  const { data: globalEntries, isLoading: globalLoading, refetch: refetchGlobal } = useGetGlobalLeaderboard(
    { limit: 50 },
    { query: { enabled: activeTab === "global" } }
  );

  const { data: myLeagues, isLoading: leaguesLoading, refetch: refetchLeagues } = useGetMyLeagues(
    {},
    { query: { enabled: activeTab === "leagues" && !!user } }
  );

  const isSelectedLeaguePending = myLeagues?.find(l => l.id === selectedLeagueId)?.myStatus === "pending";

  const { data: selectedLeague, refetch: refetchSelectedLeague } = useGetLeague(
    selectedLeagueId ?? 0,
    { query: { enabled: selectedLeagueId !== null && !!user } }
  );

  const { data: leagueLeaderboard } = useGetLeagueLeaderboard(
    selectedLeagueId ?? 0,
    { query: { enabled: selectedLeagueId !== null && !!user && !isSelectedLeaguePending } }
  );

  const { data: leagueDayPicks, refetch: refetchLeagueDayPicks } = useGetLeagueDayPicks(
    selectedLeagueId ?? 0,
    {},
    { query: { enabled: selectedLeagueId !== null && !!user && !isSelectedLeaguePending } }
  );

  const { data: leagueCurrentMatchup, refetch: refetchLeagueCurrentMatchup } = useGetLeagueCurrentMatchup(
    selectedLeagueId ?? 0,
    { query: { enabled: selectedLeagueId !== null && !!user && !isSelectedLeaguePending, refetchInterval: 30_000 } }
  );

  const { data: leagueStandings, refetch: refetchLeagueStandings } = useGetLeagueStandings(
    selectedLeagueId ?? 0,
    { query: { enabled: selectedLeagueId !== null && !!user && !isSelectedLeaguePending } }
  );

  const { data: leagueResults, refetch: refetchLeagueResults } = useGetLeagueResults(
    selectedLeagueId ?? 0,
    { query: { enabled: selectedLeagueId !== null && !!user && !isSelectedLeaguePending } }
  );

  const createLeagueMutation = useCreateLeague();
  const joinLeagueMutation = useJoinLeague();
  const removeLeagueMemberMutation = useRemoveLeagueMember();
  const approveLeagueMemberMutation = useApproveLeagueMember();

  const { data: futuresMarkets, isLoading: futuresLoading, refetch: refetchFutures } = useGetFuturesMarkets({
    query: { enabled: activeTab === "futures" && !!user },
  });

  const handleCreateLeague = async () => {
    if (!leagueName.trim() || !user) return;
    try {
      const result = await createLeagueMutation.mutateAsync({
        data: {
          name: leagueName.trim(),
        },
      });
      setLeagueName("");
      setShowCreateModal(false);
      refetchLeagues();
      setActiveTab("leagues");
      setSelectedLeagueId(result.id);

      const inviteUrl = `https://app.wnba-picks.com/join/${result.inviteCode}`;
      Alert.alert(
        "League Created!",
        `Share this invite code with friends:\n\n${result.inviteCode}`,
        [
          {
            text: "Share Link",
            onPress: () => Share.share({ message: `Rep the W — Join a league now! Use code ${result.inviteCode} or visit ${inviteUrl}` }),
          },
          { text: "Done", style: "cancel" },
        ]
      );
    } catch {
      Alert.alert("Error", "Failed to create league. Please try again.");
    }
  };

  const handleJoinLeague = async () => {
    if (!joinCode.trim() || !user) return;
    try {
      const result = await joinLeagueMutation.mutateAsync({
        inviteCode: joinCode.trim().toLowerCase(),
        data: {},
      });
      setJoinCode("");
      setShowJoinModal(false);
      await refetchLeagues();
      setActiveTab("leagues");
      setSelectedLeagueId(result.id);
    } catch {
      Alert.alert("Invalid Code", "League not found. Double-check the invite code and try again.");
    }
  };

  const handleShareLeague = (inviteCode: string) => {
    const inviteUrl = `https://app.wnba-picks.com/join/${inviteCode}`;
    Share.share({ message: `Rep the W — Join a league now! Use code ${inviteCode} or visit ${inviteUrl}` });
  };

  const handleRemoveMember = (leagueId: number, memberId: number, memberName: string, isSelf: boolean) => {
    const title = isSelf ? "Leave League" : "Remove Member";
    const message = isSelf
      ? "Are you sure you want to leave this league? You'll lose your standings and match history."
      : `Remove ${memberName} from this league?`;
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel" },
      {
        text: isSelf ? "Leave" : "Remove",
        style: "destructive",
        onPress: async () => {
          try {
            await removeLeagueMemberMutation.mutateAsync({ leagueId, userId: memberId });
            if (isSelf) {
              setSelectedLeagueId(null);
              refetchLeagues();
            } else {
              refetchLeagues();
              refetchSelectedLeague();
              refetchLeagueStandings();
              refetchLeagueResults();
              refetchLeagueDayPicks();
              refetchLeagueCurrentMatchup();
            }
          } catch {
            Alert.alert("Error", "Failed to remove member. Please try again.");
          }
        },
      },
    ]);
  };

  const handleApproveMember = async (leagueId: number, memberId: number, memberName: string) => {
    try {
      await approveLeagueMemberMutation.mutateAsync({ leagueId, userId: memberId });
      refetchSelectedLeague();
      refetchLeagues();
      refetchLeagueStandings();
      refetchLeagueCurrentMatchup();
      refetchLeagueResults();
      refetchLeagueDayPicks();
    } catch {
      Alert.alert("Error", `Failed to approve ${memberName}. Please try again.`);
    }
  };

  const getRankEmoji = (rank: number) => {
    if (rank === 1) return "🥇";
    if (rank === 2) return "🥈";
    if (rank === 3) return "🥉";
    return null;
  };

  const renderGlobalTab = () => {
    if (globalLoading) {
      return (
        <View style={styles.centerContainer}>
          <ActivityIndicator color={Colors.primary} />
        </View>
      );
    }

    if (!globalEntries || globalEntries.length === 0) {
      return (
        <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="award" size={40} color={colors.textSecondary} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>No scores yet</Text>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            Leaderboard updates once the first games are scored. Start making picks!
          </Text>
        </View>
      );
    }

    return (
      <View style={[styles.leaderboardCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={[styles.leaderboardHeader, { borderBottomColor: colors.border }]}>
          <Text style={[styles.leaderboardHeaderText, { color: colors.textSecondary }]}>RANK</Text>
          <Text style={[styles.leaderboardHeaderText, { color: colors.textSecondary, flex: 1, marginLeft: 16 }]}>PLAYER</Text>
          <Text style={[styles.leaderboardHeaderText, { color: colors.textSecondary }]}>PTS</Text>
        </View>
        {globalEntries.map((entry, index) => {
          const isCurrentUser = entry.userId === user?.userId;
          const emoji = getRankEmoji(entry.rank ?? index + 1);
          return (
            <View
              key={entry.userId}
              style={[
                styles.leaderboardRow,
                isCurrentUser && { backgroundColor: Colors.primary + "15" },
                index < globalEntries.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border },
              ]}
            >
              <View style={styles.rankCell}>
                {emoji ? (
                  <Text style={styles.rankEmoji}>{emoji}</Text>
                ) : (
                  <Text style={[styles.rankText, { color: isCurrentUser ? Colors.primary : colors.textSecondary }]}>
                    {entry.rank ?? index + 1}
                  </Text>
                )}
              </View>
              <View style={styles.usernameCell}>
                <Text style={[styles.usernameText, { color: isCurrentUser ? Colors.primary : colors.text }]} numberOfLines={1}>
                  {entry.username}
                </Text>
                {isCurrentUser && (
                  <View style={styles.youBadge}>
                    <Text style={styles.youBadgeText}>You</Text>
                  </View>
                )}
              </View>
              <Text style={[styles.scoreText, { color: isCurrentUser ? Colors.primary : colors.text }]}>
                {parseFloat(entry.totalScore).toFixed(1)}
              </Text>
            </View>
          );
        })}
      </View>
    );
  };

  const getMatchupResultStyle = (result: string | null | undefined) => {
    if (result === "win") return { bg: "#22C55E20", text: "#22C55E", label: "WIN" };
    if (result === "loss") return { bg: "#EF444420", text: "#EF4444", label: "LOSS" };
    if (result === "bye") return { bg: colors.card, text: colors.textSecondary, label: "BYE" };
    if (result === "forfeit_win") return { bg: Colors.primary + "20", text: Colors.primary, label: "W (Forfeit)" };
    if (result === "double_no_show") return { bg: "#F59E0B20", text: "#F59E0B", label: "No Show" };
    return null;
  };

  const renderCurrentMatchupCard = (matchup: LeagueCurrentMatchup) => {
    const state = matchup.state;

    if (state === "no_matchup") {
      return (
        <View style={[styles.matchupCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.matchupCardHeader}>
            <Text style={[styles.matchupCardTitle, { color: colors.textSecondary }]}>CURRENT ROUND</Text>
            <View style={[styles.resultBadge, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 }]}>
              <Text style={[styles.resultBadgeText, { color: colors.textSecondary }]}>No Matchup</Text>
            </View>
          </View>
          <Text style={[styles.matchupByeText, { color: colors.text }]}>No active matchup</Text>
          <Text style={[styles.matchupByeSub, { color: colors.textSecondary }]}>The season schedule hasn't started yet</Text>
        </View>
      );
    }

    if (state === "not_entered") {
      const opponent = matchup.opponent;
      const slateIsLive = matchup.slateIsLive;
      return (
        <View style={[styles.matchupCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.matchupCardHeader}>
            <Text style={[styles.matchupCardTitle, { color: colors.textSecondary }]}>CURRENT ROUND</Text>
            <View style={[styles.resultBadge, { backgroundColor: "#F59E0B20" }]}>
              <Text style={[styles.resultBadgeText, { color: "#F59E0B" }]}>
                {slateIsLive ? "In Progress — Not Entered" : "Not Entered"}
              </Text>
            </View>
          </View>
          <View style={styles.matchupScoreRow}>
            <View style={styles.matchupSide}>
              <Text style={[styles.matchupUsername, { color: Colors.primary }]} numberOfLines={1}>You</Text>
              <Text style={[styles.matchupScore, { color: colors.textSecondary }]}>—</Text>
            </View>
            <Text style={[styles.matchupVs, { color: colors.textSecondary }]}>VS</Text>
            <View style={[styles.matchupSide, styles.matchupSideRight]}>
              <Text style={[styles.matchupUsername, { color: colors.text }]} numberOfLines={1}>{opponent?.username ?? "Opp"}</Text>
              <Text style={[styles.matchupScore, { color: colors.textSecondary }]}>—</Text>
            </View>
          </View>
          <Text style={[styles.matchupByeSub, { color: "#F59E0B" }]}>Submit a lineup to join this matchup</Text>
        </View>
      );
    }

    if (state === "bye") {
      return (
        <View style={[styles.matchupCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.matchupCardHeader}>
            <Text style={[styles.matchupCardTitle, { color: colors.textSecondary }]}>CURRENT ROUND</Text>
            <View style={[styles.resultBadge, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 }]}>
              <Text style={[styles.resultBadgeText, { color: colors.textSecondary }]}>BYE</Text>
            </View>
          </View>
          <Text style={[styles.matchupByeText, { color: colors.text }]}>Bye this round</Text>
          <Text style={[styles.matchupByeSub, { color: colors.textSecondary }]}>Your record is unaffected</Text>
        </View>
      );
    }

    const opponent = matchup.opponent;
    const resultStyle = getMatchupResultStyle(matchup.result ?? null);

    if (state === "entering") {
      return (
        <View style={[styles.matchupCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.matchupCardHeader}>
            <Text style={[styles.matchupCardTitle, { color: colors.textSecondary }]}>CURRENT ROUND</Text>
            <View style={[styles.resultBadge, { backgroundColor: Colors.primary + "20" }]}>
              <Text style={[styles.resultBadgeText, { color: Colors.primary }]}>Entering</Text>
            </View>
          </View>
          <View style={styles.matchupScoreRow}>
            <View style={styles.matchupSide}>
              <Text style={[styles.matchupUsername, { color: Colors.primary }]} numberOfLines={1}>You</Text>
              <Text style={[styles.matchupScore, { color: colors.textSecondary }]}>—</Text>
            </View>
            <Text style={[styles.matchupVs, { color: colors.textSecondary }]}>VS</Text>
            <View style={[styles.matchupSide, styles.matchupSideRight]}>
              <Text style={[styles.matchupUsername, { color: colors.text }]} numberOfLines={1}>{opponent?.username ?? "?"}</Text>
              <Text style={[styles.matchupScore, { color: colors.textSecondary }]}>—</Text>
            </View>
          </View>
        </View>
      );
    }

    if (state === "live") {
      const myScore = matchup.myScore;
      const oppScore = matchup.opponentScore;
      const hasScores = myScore != null && oppScore != null;
      const iAmWinning = hasScores && myScore! > oppScore!;
      const isTied = hasScores && myScore! === oppScore!;
      const iAmLosing = hasScores && myScore! < oppScore!;
      const myPicks = matchup.myPicks ?? null;
      const oppPicks = matchup.opponentPicks ?? null;
      const hasBreakdown = myPicks && myPicks.length > 0;
      const slotOrder = ["guard", "post", "flex"];
      const sortedMyPicks = myPicks ? [...myPicks].sort((a, b) => slotOrder.indexOf(a.positionSlot) - slotOrder.indexOf(b.positionSlot)) : [];
      const sortedOppPicks = oppPicks ? [...oppPicks].sort((a, b) => slotOrder.indexOf(a.positionSlot) - slotOrder.indexOf(b.positionSlot)) : [];
      return (
        <TouchableOpacity
          style={[styles.matchupCard, { backgroundColor: colors.card, borderColor: matchup.slateIsLive ? Colors.primary + "50" : colors.border, borderWidth: matchup.slateIsLive ? 1.5 : 1 }]}
          onPress={hasBreakdown ? () => setMatchupExpanded((v) => !v) : undefined}
          activeOpacity={hasBreakdown ? 0.85 : 1}
        >
          <View style={styles.matchupCardHeader}>
            <Text style={[styles.matchupCardTitle, { color: colors.textSecondary }]}>CURRENT ROUND</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              {matchup.slateIsLive ? (
                <View style={[styles.resultBadge, { backgroundColor: "#FF4D6D20" }]}>
                  <View style={styles.liveDotSm} />
                  <Text style={[styles.resultBadgeText, { color: "#FF4D6D" }]}>LIVE</Text>
                </View>
              ) : (
                <View style={[styles.resultBadge, { backgroundColor: Colors.primary + "20" }]}>
                  <Text style={[styles.resultBadgeText, { color: Colors.primary }]}>Active</Text>
                </View>
              )}
              {hasBreakdown && (
                <Feather name={matchupExpanded ? "chevron-up" : "chevron-down"} size={14} color={colors.textSecondary} />
              )}
            </View>
          </View>
          <View style={styles.matchupScoreRow}>
            <View style={styles.matchupSide}>
              <Text style={[styles.matchupUsername, { color: Colors.primary }]} numberOfLines={1}>You</Text>
              <Text style={[styles.matchupScore, {
                color: iAmWinning ? "#22C55E" : iAmLosing ? "#EF4444" : colors.text,
              }]}>
                {myScore != null ? myScore.toFixed(1) : "—"}
              </Text>
              {hasScores && (
                <Text style={[styles.matchupStatusLabel, {
                  color: iAmWinning ? "#22C55E" : iAmLosing ? "#EF4444" : colors.textSecondary,
                }]}>
                  {iAmWinning ? "WINNING" : isTied ? "TIED" : "LOSING"}
                </Text>
              )}
            </View>
            <Text style={[styles.matchupVs, { color: colors.textSecondary }]}>VS</Text>
            <View style={[styles.matchupSide, styles.matchupSideRight]}>
              <Text style={[styles.matchupUsername, { color: colors.text }]} numberOfLines={1}>{opponent?.username ?? "Opp"}</Text>
              <Text style={[styles.matchupScore, {
                color: iAmLosing ? "#22C55E" : iAmWinning ? "#EF4444" : colors.text,
              }]}>
                {oppScore != null ? oppScore.toFixed(1) : "—"}
              </Text>
              {hasScores && (
                <Text style={[styles.matchupStatusLabel, {
                  color: iAmLosing ? "#22C55E" : iAmWinning ? "#EF4444" : colors.textSecondary,
                  textAlign: "right",
                }]}>
                  {iAmLosing ? "WINNING" : isTied ? "TIED" : "LOSING"}
                </Text>
              )}
            </View>
          </View>
          {matchupExpanded && hasBreakdown && (
            <View style={[styles.matchupBreakdown, { borderTopColor: colors.border }]}>
              {slotOrder.map((slot) => {
                const myPick = sortedMyPicks.find((p) => p.positionSlot === slot);
                const oppPick = sortedOppPicks.find((p) => p.positionSlot === slot);
                return (
                  <View key={slot} style={styles.matchupBreakdownRow}>
                    <View style={styles.matchupBreakdownSide}>
                      {myPick ? (
                        <>
                          <Text style={[styles.matchupBreakdownName, { color: colors.text }]} numberOfLines={1}>{myPick.playerName}</Text>
                          <Text style={[styles.matchupBreakdownScore, { color: myPick.fantasyScore != null ? Colors.primary : colors.textSecondary }]}>
                            {myPick.fantasyScore != null ? myPick.fantasyScore.toFixed(1) : "—"}
                          </Text>
                        </>
                      ) : (
                        <Text style={[styles.matchupBreakdownName, { color: colors.textSecondary }]}>—</Text>
                      )}
                    </View>
                    <View style={styles.matchupBreakdownSlotCol}>
                      <Text style={[styles.matchupBreakdownSlot, { color: colors.textSecondary }]}>{slot.toUpperCase()}</Text>
                    </View>
                    <View style={[styles.matchupBreakdownSide, styles.matchupBreakdownSideRight]}>
                      {oppPick ? (
                        <>
                          <Text style={[styles.matchupBreakdownScore, { color: oppPick.fantasyScore != null ? colors.text : colors.textSecondary }]}>
                            {oppPick.fantasyScore != null ? oppPick.fantasyScore.toFixed(1) : "—"}
                          </Text>
                          <Text style={[styles.matchupBreakdownName, { color: colors.text, textAlign: "right" }]} numberOfLines={1}>{oppPick.playerName}</Text>
                        </>
                      ) : (
                        <Text style={[styles.matchupBreakdownName, { color: colors.textSecondary, textAlign: "right" }]}>—</Text>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          )}
          {matchup.slateIsLive && (
            <Text style={[styles.matchupRefreshNote, { color: colors.textSecondary }]}>Updates every 30s</Text>
          )}
        </TouchableOpacity>
      );
    }

    if (state === "final") {
      const myScore = matchup.myScore;
      const oppScore = matchup.opponentScore;
      const result = matchup.result;
      const myPicks = matchup.myPicks ?? null;
      const oppPicks = matchup.opponentPicks ?? null;
      const hasBreakdown = myPicks && myPicks.length > 0;
      const slotOrder = ["guard", "post", "flex"];
      const sortedMyPicks = myPicks ? [...myPicks].sort((a, b) => slotOrder.indexOf(a.positionSlot) - slotOrder.indexOf(b.positionSlot)) : [];
      const sortedOppPicks = oppPicks ? [...oppPicks].sort((a, b) => slotOrder.indexOf(a.positionSlot) - slotOrder.indexOf(b.positionSlot)) : [];

      let bannerText = "";
      let bannerSub = "";
      if (result === "forfeit_win") {
        bannerText = "Forfeit W";
        bannerSub = "Opponent didn't submit — your record was updated";
      } else if (result === "double_no_show") {
        bannerText = "No Show";
        bannerSub = "Neither team submitted — round is a wash";
      } else if (result === "bye") {
        bannerText = "Bye";
        bannerSub = "Your record is unaffected";
      }

      return (
        <TouchableOpacity
          style={[styles.matchupCard, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={hasBreakdown ? () => setMatchupExpanded((v) => !v) : undefined}
          activeOpacity={hasBreakdown ? 0.85 : 1}
        >
          <View style={styles.matchupCardHeader}>
            <Text style={[styles.matchupCardTitle, { color: colors.textSecondary }]}>LAST RESULT</Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              {resultStyle && (
                <View style={[styles.resultBadge, { backgroundColor: resultStyle.bg }]}>
                  <Text style={[styles.resultBadgeText, { color: resultStyle.text }]}>{resultStyle.label}</Text>
                </View>
              )}
              {hasBreakdown && (
                <Feather name={matchupExpanded ? "chevron-up" : "chevron-down"} size={14} color={colors.textSecondary} />
              )}
            </View>
          </View>
          {bannerText ? (
            <>
              <Text style={[styles.matchupByeText, { color: colors.text }]}>{bannerText}</Text>
              <Text style={[styles.matchupByeSub, { color: colors.textSecondary }]}>{bannerSub}</Text>
            </>
          ) : (
            <View style={styles.matchupScoreRow}>
              <View style={styles.matchupSide}>
                <Text style={[styles.matchupUsername, { color: Colors.primary }]} numberOfLines={1}>You</Text>
                <Text style={[styles.matchupScore, { color: result === "win" ? Colors.primary : colors.text }]}>
                  {myScore !== null && myScore !== undefined ? myScore.toFixed(1) : "—"}
                </Text>
              </View>
              <Text style={[styles.matchupVs, { color: colors.textSecondary }]}>VS</Text>
              <View style={[styles.matchupSide, styles.matchupSideRight]}>
                <Text style={[styles.matchupUsername, { color: colors.text }]} numberOfLines={1}>{opponent?.username ?? "Opp"}</Text>
                <Text style={[styles.matchupScore, { color: result === "loss" ? "#FF4D6D" : colors.text }]}>
                  {oppScore !== null && oppScore !== undefined ? oppScore.toFixed(1) : "—"}
                </Text>
              </View>
            </View>
          )}
          {matchupExpanded && hasBreakdown && (
            <View style={[styles.matchupBreakdown, { borderTopColor: colors.border }]}>
              {slotOrder.map((slot) => {
                const myPick = sortedMyPicks.find((p) => p.positionSlot === slot);
                const oppPick = sortedOppPicks.find((p) => p.positionSlot === slot);
                return (
                  <View key={slot} style={styles.matchupBreakdownRow}>
                    <View style={styles.matchupBreakdownSide}>
                      {myPick ? (
                        <>
                          <Text style={[styles.matchupBreakdownName, { color: colors.text }]} numberOfLines={1}>{myPick.playerName}</Text>
                          <Text style={[styles.matchupBreakdownScore, { color: myPick.fantasyScore != null ? Colors.primary : colors.textSecondary }]}>
                            {myPick.fantasyScore != null ? myPick.fantasyScore.toFixed(1) : "—"}
                          </Text>
                        </>
                      ) : (
                        <Text style={[styles.matchupBreakdownName, { color: colors.textSecondary }]}>—</Text>
                      )}
                    </View>
                    <View style={styles.matchupBreakdownSlotCol}>
                      <Text style={[styles.matchupBreakdownSlot, { color: colors.textSecondary }]}>{slot.toUpperCase()}</Text>
                    </View>
                    <View style={[styles.matchupBreakdownSide, styles.matchupBreakdownSideRight]}>
                      {oppPick ? (
                        <>
                          <Text style={[styles.matchupBreakdownScore, { color: oppPick.fantasyScore != null ? colors.text : colors.textSecondary }]}>
                            {oppPick.fantasyScore != null ? oppPick.fantasyScore.toFixed(1) : "—"}
                          </Text>
                          <Text style={[styles.matchupBreakdownName, { color: colors.text, textAlign: "right" }]} numberOfLines={1}>{oppPick.playerName}</Text>
                        </>
                      ) : (
                        <Text style={[styles.matchupBreakdownName, { color: colors.textSecondary, textAlign: "right" }]}>—</Text>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </TouchableOpacity>
      );
    }

    return null;
  };

  const renderLeagueDetail = () => {
    if (!selectedLeague || (!leagueLeaderboard && !isSelectedLeaguePending)) {
      return (
        <View style={styles.centerContainer}>
          <ActivityIndicator color={Colors.primary} />
        </View>
      );
    }

    const isLocked = leagueDayPicks?.locked ?? false;
    const todayPicksMembers = leagueDayPicks?.members ?? [];
    const standings: LeagueStanding[] = leagueStandings ?? [];
    const results: LeagueH2HResult[] = leagueResults ?? [];

    const currentLeagueInfo = myLeagues?.find((l) => l.id === selectedLeagueId);
    const myStatus = currentLeagueInfo?.myStatus ?? "active";
    const isPending = myStatus === "pending";

    return (
      <>
        <TouchableOpacity
          style={styles.backRow}
          onPress={() => { setSelectedLeagueId(null); setSelectedOpponentId(null); }}
        >
          <Feather name="arrow-left" size={18} color={colors.textSecondary} />
          <Text style={[styles.backText, { color: colors.textSecondary }]}>My Leagues</Text>
        </TouchableOpacity>

        <View style={[styles.leagueDetailHeader, { backgroundColor: Colors.secondary }]}>
          <View style={styles.leagueDetailInfo}>
            <Text style={styles.leagueDetailName}>{selectedLeague.name}</Text>
            <Text style={styles.leagueDetailSub}>{selectedLeague.members?.length ?? 0} members</Text>
          </View>
          <TouchableOpacity
            style={styles.shareBtn}
            onPress={() => handleShareLeague(selectedLeague.inviteCode)}
          >
            <Feather name="share-2" size={16} color="#FFFFFF" />
            <Text style={styles.shareBtnText}>Invite</Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.inviteCodeCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.inviteCodeRow}>
            <View>
              <Text style={[styles.inviteCodeLabel, { color: colors.textSecondary }]}>INVITE CODE</Text>
              <Text style={[styles.inviteCodeValue, { color: colors.text }]}>{selectedLeague.inviteCode}</Text>
            </View>
            <TouchableOpacity
              style={[styles.inviteCopyBtn, { backgroundColor: Colors.primary + "20" }]}
              onPress={() => handleShareLeague(selectedLeague.inviteCode)}
            >
              <Feather name="share-2" size={14} color={Colors.primary} />
              <Text style={[styles.inviteCopyBtnText, { color: Colors.primary }]}>Share</Text>
            </TouchableOpacity>
          </View>
        </View>

        {(() => {
          const isCreator = user?.userId === selectedLeague.createdBy;
          const members = selectedLeague.members ?? [];
          const pendingMembers = selectedLeague.pendingMembers ?? [];
          if (members.length === 0 && pendingMembers.length === 0) return null;

          return (
            <>
              <View style={styles.dayPicksHeader}>
                <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>MEMBERS</Text>
              </View>

              {pendingMembers.length > 0 && isCreator && (
                <View style={[styles.leaderboardCard, { backgroundColor: colors.card, borderColor: "#F59E0B60", borderWidth: 1.5, marginBottom: 12 }]}>
                  <View style={[styles.leaderboardRow, { backgroundColor: "#F59E0B10", borderBottomWidth: 1, borderBottomColor: colors.border }]}>
                    <Feather name="clock" size={14} color="#F59E0B" />
                    <Text style={{ fontSize: 12, fontFamily: "Inter_600SemiBold", color: "#F59E0B", marginLeft: 6 }}>
                      {pendingMembers.length} pending approval
                    </Text>
                  </View>
                  {pendingMembers.map((member, index) => (
                    <View
                      key={member.userId}
                      style={[
                        styles.leaderboardRow,
                        index < pendingMembers.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border },
                      ]}
                    >
                      <View style={[styles.memberAvatarSm, { backgroundColor: "#F59E0B" }]}>
                        <Text style={styles.memberAvatarSmText}>{member.username.charAt(0).toUpperCase()}</Text>
                      </View>
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={[styles.usernameText, { color: colors.text }]} numberOfLines={1}>
                          {member.username}
                        </Text>
                        <Text style={[styles.memberWeeklyScore, { color: colors.textSecondary }]}>Waiting for approval</Text>
                      </View>
                      <View style={{ flexDirection: "row", gap: 8 }}>
                        <TouchableOpacity
                          style={[styles.removeMemberBtn, { borderColor: "#22C55E40", backgroundColor: "#22C55E10" }]}
                          onPress={() => handleApproveMember(selectedLeagueId!, member.userId, member.username)}
                        >
                          <Text style={[styles.removeMemberBtnText, { color: "#22C55E" }]}>Approve</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.removeMemberBtn, { borderColor: "#EF444440" }]}
                          onPress={() => handleRemoveMember(selectedLeagueId!, member.userId, member.username, false)}
                        >
                          <Text style={[styles.removeMemberBtnText, { color: "#EF4444" }]}>Dismiss</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              {members.length > 0 && (
                <View style={[styles.leaderboardCard, { backgroundColor: colors.card, borderColor: colors.border, marginBottom: 16 }]}>
                  {members.map((member, index) => {
                    const isCurrentUser = member.userId === user?.userId;
                    const canRemove = isCreator && !isCurrentUser;
                    const canLeave = isCurrentUser && !isCreator;
                    const weeklyScore = member.weeklyScore ? parseFloat(member.weeklyScore) : null;
                    return (
                      <View
                        key={member.userId}
                        style={[
                          styles.leaderboardRow,
                          isCurrentUser && { backgroundColor: Colors.primary + "10" },
                          index < members.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border },
                        ]}
                      >
                        <View style={[styles.memberAvatarSm, { backgroundColor: isCurrentUser ? Colors.primary : Colors.secondary }]}>
                          <Text style={styles.memberAvatarSmText}>{member.username.charAt(0).toUpperCase()}</Text>
                        </View>
                        <View style={{ flex: 1, marginLeft: 10 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <Text style={[styles.usernameText, { color: isCurrentUser ? Colors.primary : colors.text }]} numberOfLines={1}>
                              {member.username}
                            </Text>
                            {isCurrentUser && (
                              <View style={styles.youBadge}>
                                <Text style={styles.youBadgeText}>You</Text>
                              </View>
                            )}
                            {member.userId === selectedLeague.createdBy && (
                              <View style={[styles.youBadge, { backgroundColor: Colors.secondary }]}>
                                <Text style={styles.youBadgeText}>Owner</Text>
                              </View>
                            )}
                          </View>
                          {weeklyScore !== null && weeklyScore > 0 && (
                            <Text style={[styles.memberWeeklyScore, { color: colors.textSecondary }]}>
                              {weeklyScore.toFixed(1)} pts this week
                            </Text>
                          )}
                        </View>
                        {(canRemove || canLeave) && (
                          <TouchableOpacity
                            style={[styles.removeMemberBtn, { borderColor: canLeave ? colors.border : "#EF444440" }]}
                            onPress={() => handleRemoveMember(
                              selectedLeagueId!,
                              member.userId,
                              member.username,
                              isCurrentUser
                            )}
                          >
                            <Text style={[styles.removeMemberBtnText, { color: canLeave ? colors.textSecondary : "#EF4444" }]}>
                              {canLeave ? "Leave" : "Remove"}
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}
            </>
          );
        })()}

        {isPending && (
          <View style={[styles.leaderboardCard, { backgroundColor: "#F59E0B10", borderColor: "#F59E0B60", borderWidth: 1.5, marginBottom: 16, padding: 16, alignItems: "center" }]}>
            <Feather name="clock" size={22} color="#F59E0B" />
            <Text style={{ fontFamily: "Inter_700Bold", fontSize: 15, color: "#F59E0B", marginTop: 8, marginBottom: 4 }}>Awaiting Approval</Text>
            <Text style={{ fontFamily: "Inter_400Regular", fontSize: 13, color: colors.textSecondary, textAlign: "center" }}>
              The league creator needs to approve your membership before you can participate in matchups and see standings.
            </Text>
            <TouchableOpacity
              style={[styles.removeButton, { marginTop: 12, paddingHorizontal: 16, borderColor: "#F59E0B80" }]}
              onPress={() => user && handleRemoveMember(selectedLeagueId!, user.userId, "this league", true)}
            >
              <Text style={[styles.removeButtonText, { color: "#F59E0B" }]}>Cancel Request</Text>
            </TouchableOpacity>
          </View>
        )}

        {!isPending && leagueCurrentMatchup && renderCurrentMatchupCard(leagueCurrentMatchup)}

        {!isPending && (
        <>
        <View style={styles.dayPicksHeader}>
          <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>STANDINGS</Text>
        </View>

        <View style={[styles.leaderboardCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.leaderboardHeader, { borderBottomColor: colors.border }]}>
            <Text style={[styles.leaderboardHeaderText, { color: colors.textSecondary, width: 28 }]}>#</Text>
            <Text style={[styles.leaderboardHeaderText, { color: colors.textSecondary, flex: 1, marginLeft: 8 }]}>MEMBER</Text>
            <Text style={[styles.leaderboardHeaderText, { color: colors.textSecondary, width: 28, textAlign: "center" }]}>W</Text>
            <Text style={[styles.leaderboardHeaderText, { color: colors.textSecondary, width: 28, textAlign: "center" }]}>L</Text>
            <Text style={[styles.leaderboardHeaderText, { color: colors.textSecondary, width: 28, textAlign: "center" }]}>B</Text>
            <Text style={[styles.leaderboardHeaderText, { color: colors.textSecondary, width: 44, textAlign: "right" }]}>PTS</Text>
          </View>
          {standings.length === 0 ? (
            <View style={styles.emptyLeagueMembers}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Season record starts after first matchup</Text>
            </View>
          ) : standings.map((entry, index) => {
            const isCurrentUser = entry.userId === user?.userId;
            const isSelected = selectedOpponentId === entry.userId;
            const streakNum = entry.currentStreak;
            const streakStr = streakNum > 0 ? `W${streakNum}` : streakNum < 0 ? `L${Math.abs(streakNum)}` : "—";
            const streakColor = streakNum > 0 ? "#22C55E" : streakNum < 0 ? "#EF4444" : colors.textSecondary;
            return (
              <TouchableOpacity
                key={entry.userId}
                activeOpacity={isCurrentUser ? 1 : 0.7}
                onPress={() => {
                  if (!isCurrentUser) {
                    setSelectedOpponentId(isSelected ? null : entry.userId);
                  }
                }}
                style={[
                  styles.leaderboardRow,
                  isCurrentUser && { backgroundColor: Colors.primary + "15" },
                  isSelected && { backgroundColor: Colors.secondary + "20" },
                  index < standings.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border },
                ]}
              >
                <Text style={[styles.rankText, { color: isCurrentUser ? Colors.primary : colors.textSecondary, width: 28, textAlign: "center" }]}>
                  {index + 1}
                </Text>
                <View style={[styles.usernameCell, { marginLeft: 8 }]}>
                  <Text style={[styles.usernameText, { color: isCurrentUser ? Colors.primary : isSelected ? Colors.secondary : colors.text }]} numberOfLines={1}>
                    {entry.username}
                  </Text>
                  {isCurrentUser && (
                    <View style={styles.youBadge}>
                      <Text style={styles.youBadgeText}>You</Text>
                    </View>
                  )}
                  {streakNum !== 0 && (
                    <Text style={[styles.streakBadge, { color: streakColor }]}>{streakStr}</Text>
                  )}
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", width: 36, justifyContent: "flex-end" }}>
                  <Text style={[styles.standingCell, { color: "#22C55E", width: "auto" }]}>{entry.wins}</Text>
                  {entry.forfeitsReceived > 0 && (
                    <Text style={{ fontSize: 9, color: Colors.primary, marginLeft: 1, fontWeight: "700" }}>FF</Text>
                  )}
                </View>
                <Text style={[styles.standingCell, { color: "#EF4444" }]}>{entry.losses}</Text>
                <Text style={[styles.standingCell, { color: colors.textSecondary }]}>{entry.byes}</Text>
                <Text style={[styles.scoreText, { color: isCurrentUser ? Colors.primary : colors.text, width: 44 }]}>
                  {parseFloat(entry.totalScore).toFixed(0)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {results.length > 0 && (() => {
          const selectedOpponentName = selectedOpponentId
            ? standings.find((s) => s.userId === selectedOpponentId)?.username
            : null;
          const filteredResults = selectedOpponentId
            ? results.filter((r) => r.opponentId === selectedOpponentId)
            : results;
          return (
            <>
              <View style={styles.dayPicksHeader}>
                <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
                  {selectedOpponentName ? `VS ${selectedOpponentName.toUpperCase()}` : "RESULTS HISTORY"}
                </Text>
                {selectedOpponentId && (
                  <TouchableOpacity onPress={() => setSelectedOpponentId(null)} style={styles.clearFilterBtn}>
                    <Feather name="x" size={12} color={colors.textSecondary} />
                    <Text style={[styles.clearFilterText, { color: colors.textSecondary }]}>All</Text>
                  </TouchableOpacity>
                )}
              </View>
              {filteredResults.length === 0 ? (
                <View style={[styles.leaderboardCard, { backgroundColor: colors.card, borderColor: colors.border, marginBottom: 16 }]}>
                  <View style={styles.emptyLeagueMembers}>
                    <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                      No matchups against {selectedOpponentName} yet
                    </Text>
                  </View>
                </View>
              ) : (
                <View style={[styles.leaderboardCard, { backgroundColor: colors.card, borderColor: colors.border, marginBottom: 16 }]}>
                  {filteredResults.map((r, index) => {
                    const resultStyle = getMatchupResultStyle(r.result);
                    const isBye = r.result === "bye";
                    return (
                      <View
                        key={index}
                        style={[
                          styles.leaderboardRow,
                          index < filteredResults.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <View style={styles.resultRowTop}>
                            {resultStyle && (
                              <View style={[styles.resultBadgeSm, { backgroundColor: resultStyle.bg }]}>
                                <Text style={[styles.resultBadgeSmText, { color: resultStyle.text }]}>{resultStyle.label}</Text>
                              </View>
                            )}
                            <Text style={[styles.resultOpponent, { color: colors.text }]} numberOfLines={1}>
                              {isBye ? "Bye round" : `vs ${r.opponentUsername ?? "?"}`}
                            </Text>
                            {r.isForfeit && (
                              <Text style={[styles.resultForfeitNote, { color: colors.textSecondary }]}>Forfeit</Text>
                            )}
                          </View>
                          {r.slateDate && (
                            <Text style={[styles.resultDate, { color: colors.textSecondary }]}>{r.slateDate}</Text>
                          )}
                        </View>
                        {!isBye && r.myScore != null && r.opponentScore != null && (
                          <Text style={[styles.resultScore, { color: colors.textSecondary }]}>
                            {parseFloat(r.myScore).toFixed(1)} – {parseFloat(r.opponentScore).toFixed(1)}
                          </Text>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}
            </>
          );
        })()}

        <View style={styles.dayPicksSection}>
          <View style={styles.dayPicksHeader}>
            <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>TODAY'S PICKS</Text>
            {isLocked ? (
              <View style={styles.unlockedBadge}>
                <Feather name="unlock" size={11} color={Colors.primary} />
                <Text style={[styles.lockBadgeText, { color: Colors.primary }]}>Revealed</Text>
              </View>
            ) : (
              <View style={[styles.lockedBadge, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Feather name="lock" size={11} color={colors.textSecondary} />
                <Text style={[styles.lockBadgeText, { color: colors.textSecondary }]}>Locks at tip-off</Text>
              </View>
            )}
          </View>

          {!isLocked ? (
            <View style={[styles.lockedCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name="lock" size={28} color={colors.textSecondary} />
              <Text style={[styles.lockedTitle, { color: colors.text }]}>Picks hidden until tip-off</Text>
              <Text style={[styles.lockedSub, { color: colors.textSecondary }]}>
                Member picks are revealed once the first game of the day locks.
              </Text>
            </View>
          ) : todayPicksMembers.length === 0 ? (
            <View style={[styles.lockedCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name="users" size={28} color={colors.textSecondary} />
              <Text style={[styles.lockedTitle, { color: colors.text }]}>No picks today</Text>
              <Text style={[styles.lockedSub, { color: colors.textSecondary }]}>
                No league members submitted a lineup for today.
              </Text>
            </View>
          ) : (
            <View style={styles.memberPicksList}>
              {todayPicksMembers.map((member) => {
                const isCurrentUser = member.userId === user?.userId;
                const memberScore = parseFloat(member.totalScore ?? "0");
                return (
                  <View
                    key={member.userId}
                    style={[styles.memberPickCard, { backgroundColor: colors.card, borderColor: isCurrentUser ? Colors.primary : colors.border }]}
                  >
                    <View style={styles.memberPickHeader}>
                      <Text style={[styles.memberPickUsername, { color: isCurrentUser ? Colors.primary : colors.text }]}>
                        {member.username}{isCurrentUser ? " (You)" : ""}
                      </Text>
                      <Text style={[styles.memberPickScore, { color: memberScore > 0 ? Colors.primary : colors.textSecondary }]}>
                        {memberScore > 0 ? memberScore.toFixed(1) : "—"} pts
                      </Text>
                    </View>
                    {member.picks.length === 0 ? (
                      <Text style={[styles.noPicksText, { color: colors.textSecondary }]}>No lineup submitted</Text>
                    ) : (
                      <View style={styles.picksList}>
                        {member.picks.map((pick, i) => (
                          <View key={i} style={styles.pickItem}>
                            <View style={[styles.positionBadge, { backgroundColor: Colors.secondary }]}>
                              <Text style={styles.positionBadgeText}>{pick.positionSlot}</Text>
                            </View>
                            <Text style={[styles.pickPlayerName, { color: colors.text }]} numberOfLines={1}>
                              {pick.playerName}
                            </Text>
                            <Text style={[styles.pickPlayerTeam, { color: colors.textSecondary }]}>
                              {pick.playerTeam}
                            </Text>
                            {pick.fantasyScore !== null && (
                              <Text style={[styles.pickScore, { color: Colors.primary }]}>
                                {parseFloat(pick.fantasyScore ?? "0").toFixed(1)}
                              </Text>
                            )}
                          </View>
                        ))}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )}
        </View>
        </>
        )}
      </>
    );
  };

  const renderLeaguesTab = () => {
    if (selectedLeagueId !== null) {
      return renderLeagueDetail();
    }

    return (
      <>
        <View style={styles.leagueActions}>
          <TouchableOpacity
            style={[styles.leagueActionBtn, { backgroundColor: Colors.primary }]}
            onPress={() => setShowCreateModal(true)}
          >
            <Feather name="plus" size={16} color="#FFFFFF" />
            <Text style={styles.leagueActionBtnText}>Create League</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.leagueActionBtn, { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }]}
            onPress={() => setShowJoinModal(true)}
          >
            <Feather name="link" size={16} color={colors.text} />
            <Text style={[styles.leagueActionBtnText, { color: colors.text }]}>Join League</Text>
          </TouchableOpacity>
        </View>

        {leaguesLoading ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator color={Colors.primary} />
          </View>
        ) : !myLeagues || myLeagues.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="users" size={40} color={colors.textSecondary} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No leagues yet</Text>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              Create a league and invite friends, or join one with an invite code.
            </Text>
          </View>
        ) : (
          <View style={styles.leagueList}>
            {myLeagues.map((league) => (
              <TouchableOpacity
                key={league.id}
                style={[styles.leagueListItem, { backgroundColor: colors.card, borderColor: colors.border }]}
                onPress={() => { setSelectedLeagueId(league.id); setSelectedOpponentId(null); }}
              >
                <View style={[styles.leagueIcon, { backgroundColor: Colors.secondary }]}>
                  <Feather name="award" size={20} color="#FFFFFF" />
                </View>
                <View style={styles.leagueListInfo}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Text style={[styles.leagueListName, { color: colors.text }]}>{league.name}</Text>
                    {league.myStatus === "pending" && (
                      <View style={{ backgroundColor: "#F59E0B20", borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 }}>
                        <Text style={{ fontSize: 10, fontFamily: "Inter_600SemiBold", color: "#F59E0B" }}>Pending</Text>
                      </View>
                    )}
                  </View>
                  <Text style={[styles.leagueListSub, { color: colors.textSecondary }]}>
                    {league.memberCount ?? 1} {(league.memberCount ?? 1) === 1 ? "member" : "members"} · {league.inviteCode}
                  </Text>
                </View>
                <Feather name="chevron-right" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            ))}
          </View>
        )}
      </>
    );
  };

  const renderFuturesTab = () => {
    if (futuresLoading) {
      return (
        <View style={styles.centerContainer}>
          <ActivityIndicator color={Colors.primary} />
        </View>
      );
    }

    if (!futuresMarkets || futuresMarkets.length === 0) {
      return (
        <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="trending-up" size={40} color={colors.textSecondary} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>No futures markets yet</Text>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            Season-long prediction markets will appear here once the season is set up.
          </Text>
        </View>
      );
    }

    return (
      <View style={styles.futuresGrid}>
        {futuresMarkets.map((market) => renderFuturesMarketCard(market))}
      </View>
    );
  };

  const renderFuturesMarketCard = (market: FuturesMarketSummary) => {
    const isLocked = !!market.userPick;
    const pick = market.userPick;
    const leader = market.leader;
    const movement = pick && pick.currentProb !== null && pick.currentProb !== undefined
      ? pick.currentProb - pick.probAtLock
      : null;

    return (
      <TouchableOpacity
        key={market.id}
        style={[
          styles.futuresCard,
          { backgroundColor: colors.card, borderColor: isLocked ? Colors.primary + "50" : colors.border },
          isLocked && { borderWidth: 1.5 },
        ]}
        onPress={() => {
          router.push({
            pathname: "/(tabs)/futures-market",
            params: { marketId: String(market.id), marketTitle: market.title },
          });
        }}
      >
        <View style={styles.futuresCardHeader}>
          <View style={[styles.futuresCategoryBadge, { backgroundColor: Colors.secondary + "25" }]}>
            <Text style={[styles.futuresCategoryText, { color: Colors.secondary }]}>{market.category}</Text>
          </View>
          {isLocked && (
            <View style={[styles.lockedBadgeSm, { backgroundColor: Colors.primary + "20" }]}>
              <Feather name="lock" size={10} color={Colors.primary} />
              <Text style={[styles.lockedBadgeSmText, { color: Colors.primary }]}>Locked</Text>
            </View>
          )}
        </View>

        <Text style={[styles.futuresCardTitle, { color: colors.text }]}>{market.title}</Text>

        {!isLocked ? (
          <>
            {leader ? (
              <View style={styles.futuresLeaderRow}>
                <View style={[styles.futuresLeaderAvatar, { backgroundColor: Colors.secondary }]}>
                  <Text style={styles.futuresLeaderInitial}>{leader.name.charAt(0)}</Text>
                </View>
                <View style={styles.futuresLeaderInfo}>
                  <Text style={[styles.futuresLeaderName, { color: colors.text }]} numberOfLines={1}>{leader.name}</Text>
                  {leader.team && (
                    <Text style={[styles.futuresLeaderSub, { color: colors.textSecondary }]}>{leader.team}</Text>
                  )}
                </View>
                <Text style={[styles.futuresLeaderProb, { color: Colors.primary }]}>{leader.probability}%</Text>
              </View>
            ) : (
              <View style={styles.futuresLeaderRow}>
                <Text style={[styles.futuresLeaderSub, { color: colors.textSecondary }]}>No odds set yet</Text>
              </View>
            )}
            <View style={[styles.futuresCta, { backgroundColor: Colors.primary }]}>
              <Feather name="trending-up" size={13} color="#FFFFFF" />
              <Text style={styles.futuresCtaText}>Make your pick</Text>
            </View>
          </>
        ) : (
          <>
            <View style={styles.futuresPickedRow}>
              <View style={[styles.futuresLeaderAvatar, { backgroundColor: Colors.primary }]}>
                <Text style={styles.futuresLeaderInitial}>{pick!.candidateName.charAt(0)}</Text>
              </View>
              <View style={styles.futuresLeaderInfo}>
                <Text style={[styles.futuresLeaderName, { color: colors.text }]} numberOfLines={1}>{pick!.candidateName}</Text>
                {pick!.candidateTeam && (
                  <Text style={[styles.futuresLeaderSub, { color: colors.textSecondary }]}>{pick!.candidateTeam}</Text>
                )}
              </View>
              <View style={styles.futuresProbCol}>
                <Text style={[styles.futuresLeaderProb, { color: Colors.primary }]}>
                  {pick!.currentProb !== null && pick!.currentProb !== undefined ? pick!.currentProb : pick!.probAtLock}%
                </Text>
                {movement !== null && movement !== 0 && (
                  <View style={styles.movementRow}>
                    <Feather
                      name={movement > 0 ? "arrow-up" : "arrow-down"}
                      size={11}
                      color={movement > 0 ? "#22C55E" : "#EF4444"}
                    />
                    <Text style={[styles.movementText, { color: movement > 0 ? "#22C55E" : "#EF4444" }]}>
                      {Math.abs(movement)}%
                    </Text>
                  </View>
                )}
              </View>
            </View>
            <View style={styles.futuresLockedFooter}>
              <Text style={[styles.futuresLockedFooterText, { color: colors.textSecondary }]}>
                Locked at {pick!.probAtLock}%
              </Text>
              <View style={styles.futuresSparklineRow}>
                {pick!.history && pick!.history.length >= 2 && (
                  <MiniSparkline
                    history={pick!.history}
                    color={movement !== null && movement > 0 ? "#22C55E" : movement !== null && movement < 0 ? "#EF4444" : Colors.primary}
                    width={50}
                    height={18}
                  />
                )}
                <Feather name="chevron-right" size={14} color={colors.textSecondary} />
              </View>
            </View>
          </>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingTop: topPadding + 16, paddingBottom: Platform.OS === "web" ? 120 : 100 }}
      refreshControl={
        <RefreshControl
          refreshing={false}
          onRefresh={() => {
            refetchGlobal();
            refetchLeagues();
            refetchFutures();
          }}
          tintColor={Colors.primary}
        />
      }
    >
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Leaderboard</Text>
        {activeTab === "global" && globalEntries && globalEntries.length > 0 && (
          <Text style={[styles.headerSub, { color: colors.textSecondary }]}>This week</Text>
        )}
      </View>

      <View style={[styles.tabRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <TouchableOpacity
          style={[styles.tab, activeTab === "global" && { backgroundColor: Colors.primary }]}
          onPress={() => { setActiveTab("global"); setSelectedLeagueId(null); }}
        >
          <Text style={[styles.tabText, activeTab === "global" ? styles.tabTextActive : { color: colors.textSecondary }]}>
            Global
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === "leagues" && { backgroundColor: Colors.primary }]}
          onPress={() => setActiveTab("leagues")}
        >
          <Text style={[styles.tabText, activeTab === "leagues" ? styles.tabTextActive : { color: colors.textSecondary }]}>
            My Leagues
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === "futures" && { backgroundColor: Colors.primary }]}
          onPress={() => setActiveTab("futures")}
        >
          <Text style={[styles.tabText, activeTab === "futures" ? styles.tabTextActive : { color: colors.textSecondary }]}>
            Futures
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.content}>
        {activeTab === "global" ? renderGlobalTab() : activeTab === "futures" ? renderFuturesTab() : renderLeaguesTab()}
      </View>

      <Modal visible={showCreateModal} transparent animationType="slide">
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <View style={[styles.modalSheet, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Create a League</Text>
            <Text style={[styles.modalSub, { color: colors.textSecondary }]}>
              Give your league a name. You'll get a shareable invite code.
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.background, color: colors.text, borderColor: colors.border }]}
              placeholder="League name"
              placeholderTextColor={colors.textSecondary}
              value={leagueName}
              onChangeText={setLeagueName}
              maxLength={40}
              autoFocus
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, { borderColor: colors.border, borderWidth: 1 }]}
                onPress={() => { setShowCreateModal(false); setLeagueName(""); }}
              >
                <Text style={[styles.modalBtnText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: Colors.primary, opacity: leagueName.trim() ? 1 : 0.5 }]}
                onPress={handleCreateLeague}
                disabled={!leagueName.trim() || createLeagueMutation.isPending}
              >
                {createLeagueMutation.isPending ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={[styles.modalBtnText, { color: "#FFFFFF" }]}>Create</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={showJoinModal} transparent animationType="slide">
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <View style={[styles.modalSheet, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Join a League</Text>
            <Text style={[styles.modalSub, { color: colors.textSecondary }]}>
              Enter the invite code shared by your friend (e.g. wn-x4k9).
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.background, color: colors.text, borderColor: colors.border }]}
              placeholder="wn-xxxx"
              placeholderTextColor={colors.textSecondary}
              value={joinCode}
              onChangeText={setJoinCode}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={10}
              autoFocus
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, { borderColor: colors.border, borderWidth: 1 }]}
                onPress={() => { setShowJoinModal(false); setJoinCode(""); }}
              >
                <Text style={[styles.modalBtnText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: Colors.primary, opacity: joinCode.trim() ? 1 : 0.5 }]}
                onPress={handleJoinLeague}
                disabled={!joinCode.trim() || joinLeagueMutation.isPending}
              >
                {joinLeagueMutation.isPending ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={[styles.modalBtnText, { color: "#FFFFFF" }]}>Join</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 20,
    marginBottom: 20,
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
  },
  headerTitle: {
    fontSize: 28,
    fontFamily: "PlusJakartaSans_700Bold",
    letterSpacing: -0.5,
  },
  headerSub: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  tabRow: {
    flexDirection: "row",
    marginHorizontal: 20,
    borderRadius: 12,
    borderWidth: 1,
    padding: 4,
    marginBottom: 20,
  },
  tab: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 9,
    alignItems: "center",
  },
  tabText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  tabTextActive: { color: "#FFFFFF" },
  content: { paddingHorizontal: 20 },
  centerContainer: {
    padding: 40,
    alignItems: "center",
  },
  emptyCard: {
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
  leaderboardCard: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
    marginBottom: 16,
  },
  leaderboardHeader: {
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    alignItems: "center",
  },
  leaderboardHeaderText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.5,
  },
  leaderboardRow: {
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: "center",
  },
  rankCell: {
    width: 36,
    alignItems: "center",
  },
  rankEmoji: {
    fontSize: 20,
  },
  rankText: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  usernameCell: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginLeft: 16,
  },
  usernameText: {
    fontSize: 15,
    fontFamily: "Inter_500Medium",
    flex: 1,
  },
  youBadge: {
    backgroundColor: Colors.primary,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  youBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  scoreText: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    minWidth: 50,
    textAlign: "right",
  },
  leagueActions: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 16,
  },
  leagueActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
  },
  leagueActionBtnText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: "#FFFFFF",
  },
  leagueList: { gap: 10 },
  leagueListItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  leagueIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  leagueListInfo: { flex: 1 },
  leagueListName: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  leagueListSub: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  backRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 16,
  },
  backText: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  leagueDetailHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 20,
    borderRadius: 16,
    marginBottom: 12,
  },
  leagueDetailInfo: { flex: 1 },
  leagueDetailName: {
    color: "#FFFFFF",
    fontSize: 20,
    fontFamily: "PlusJakartaSans_700Bold",
  },
  leagueDetailSub: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255,255,255,0.15)",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  shareBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  inviteCodeCard: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  inviteCodeLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.5,
  },
  inviteCodeValue: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    letterSpacing: 1,
  },
  inviteCodeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  inviteCopyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  inviteCopyBtnText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  memberAvatarSm: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  memberAvatarSmText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  memberWeeklyScore: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  removeMemberBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  removeMemberBtnText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
  },
  emptyLeagueMembers: {
    padding: 24,
    alignItems: "center",
  },
  matchupCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 12,
    gap: 8,
  },
  matchupCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  matchupCardTitle: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.5,
  },
  resultBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  resultBadgeText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.3,
  },
  matchupByeText: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  matchupByeSub: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
  },
  matchupScoreRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  matchupSide: {
    flex: 1,
    gap: 2,
  },
  matchupSideRight: {
    alignItems: "flex-end",
  },
  matchupUsername: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  matchupScore: {
    fontSize: 28,
    fontFamily: "PlusJakartaSans_700Bold",
    letterSpacing: -1,
  },
  matchupVs: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    marginHorizontal: 8,
  },
  matchupRefreshNote: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    marginTop: 2,
  },
  matchupStatusLabel: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.4,
    marginTop: 2,
  },
  liveDotSm: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#FF4D6D",
  },
  matchupBreakdown: {
    borderTopWidth: 1,
    marginTop: 4,
    paddingTop: 10,
    gap: 8,
  },
  matchupBreakdownRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  matchupBreakdownSide: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  matchupBreakdownSideRight: {
    justifyContent: "flex-end",
  },
  matchupBreakdownSlotCol: {
    width: 44,
    alignItems: "center",
  },
  matchupBreakdownSlot: {
    fontSize: 9,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
  },
  matchupBreakdownName: {
    flex: 1,
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  matchupBreakdownScore: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    minWidth: 30,
    textAlign: "right",
  },
  standingCell: {
    width: 28,
    textAlign: "center",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  streakBadge: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.3,
  },
  resultRowTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  resultBadgeSm: {
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  resultBadgeSmText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.3,
  },
  resultOpponent: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    flex: 1,
  },
  resultForfeitNote: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  resultDate: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  resultScore: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    minWidth: 70,
    textAlign: "right",
  },
  dayPicksSection: {
    marginTop: 4,
    marginBottom: 16,
  },
  dayPicksHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  sectionLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1,
  },
  lockedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  unlockedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  lockBadgeText: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
  },
  lockedCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 24,
    alignItems: "center",
    gap: 8,
  },
  lockedTitle: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  lockedSub: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 18,
  },
  memberPicksList: {
    gap: 10,
  },
  memberPickCard: {
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 14,
  },
  memberPickHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  memberPickUsername: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  memberPickScore: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  noPicksText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
  },
  picksList: {
    gap: 6,
  },
  pickItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  positionBadge: {
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    minWidth: 32,
    alignItems: "center",
  },
  positionBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  pickPlayerName: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  pickPlayerTeam: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  pickScore: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
    minWidth: 36,
    textAlign: "right",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 28,
    gap: 16,
  },
  modalTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
  },
  modalSub: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    lineHeight: 20,
    marginTop: -8,
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    fontFamily: "Inter_400Regular",
  },
  modalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
  modalBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBtnText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  futuresGrid: {
    gap: 12,
  },
  futuresCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  futuresCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  futuresCategoryBadge: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  futuresCategoryText: {
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  lockedBadgeSm: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  lockedBadgeSmText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  futuresCardTitle: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  futuresLeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  futuresLeaderAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  futuresLeaderInitial: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  futuresLeaderInfo: {
    flex: 1,
  },
  futuresLeaderName: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  futuresLeaderSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  futuresLeaderProb: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
  },
  futuresCta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 2,
  },
  futuresCtaText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  futuresPickedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  futuresProbCol: {
    alignItems: "flex-end",
    gap: 2,
  },
  movementRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  movementText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  futuresLockedFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 2,
  },
  futuresLockedFooterText: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  futuresSparklineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  clearFilterBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  clearFilterText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
});
