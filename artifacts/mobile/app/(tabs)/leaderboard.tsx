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
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import Colors from "@/constants/colors";
import { useUser } from "@/contexts/UserContext";
import {
  useGetGlobalLeaderboard,
  useGetMyLeagues,
  useGetLeagueLeaderboard,
  useGetLeague,
  useGetLeagueDayPicks,
  useCreateLeague,
  useJoinLeague,
} from "@workspace/api-client-react";

type MainTab = "global" | "leagues";

export default function LeaderboardScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const colors = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();
  const { user } = useUser();
  const [activeTab, setActiveTab] = useState<MainTab>("global");
  const [selectedLeagueId, setSelectedLeagueId] = useState<number | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [leagueName, setLeagueName] = useState("");
  const [joinCode, setJoinCode] = useState("");

  const topPadding = Platform.OS === "web" ? 67 : insets.top;

  const { data: globalEntries, isLoading: globalLoading, refetch: refetchGlobal } = useGetGlobalLeaderboard(
    { limit: 50 },
    { query: { enabled: activeTab === "global" } }
  );

  const { data: myLeagues, isLoading: leaguesLoading, refetch: refetchLeagues } = useGetMyLeagues(
    { userId: user?.userId ?? 0 },
    { query: { enabled: activeTab === "leagues" && !!user } }
  );

  const { data: selectedLeague } = useGetLeague(
    selectedLeagueId ?? 0,
    { query: { enabled: selectedLeagueId !== null } }
  );

  const { data: leagueLeaderboard } = useGetLeagueLeaderboard(
    selectedLeagueId ?? 0,
    { query: { enabled: selectedLeagueId !== null } }
  );

  const { data: leagueDayPicks } = useGetLeagueDayPicks(
    selectedLeagueId ?? 0,
    { userId: user?.userId ?? 0 },
    { query: { enabled: selectedLeagueId !== null && !!user } }
  );

  const createLeagueMutation = useCreateLeague();
  const joinLeagueMutation = useJoinLeague();

  const handleCreateLeague = async () => {
    if (!leagueName.trim() || !user) return;
    try {
      const result = await createLeagueMutation.mutateAsync({
        data: {
          name: leagueName.trim(),
          userId: user.userId,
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
            onPress: () => Share.share({ message: `Join my WNBA picks league! Use code ${result.inviteCode} or visit ${inviteUrl}` }),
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
        data: { userId: user.userId },
      });
      setJoinCode("");
      setShowJoinModal(false);
      refetchLeagues();
      setActiveTab("leagues");
      setSelectedLeagueId(result.id);
    } catch {
      Alert.alert("Invalid Code", "League not found. Double-check the invite code and try again.");
    }
  };

  const handleShareLeague = (inviteCode: string) => {
    const inviteUrl = `https://app.wnba-picks.com/join/${inviteCode}`;
    Share.share({ message: `Join my WNBA picks league! Use code ${inviteCode} or visit ${inviteUrl}` });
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

  const renderLeagueDetail = () => {
    if (!selectedLeague || !leagueLeaderboard) {
      return (
        <View style={styles.centerContainer}>
          <ActivityIndicator color={Colors.primary} />
        </View>
      );
    }

    const sortedMembers = [...(leagueLeaderboard)].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
    const isLocked = leagueDayPicks?.locked ?? false;
    const todayPicksMembers = leagueDayPicks?.members ?? [];

    return (
      <>
        <TouchableOpacity
          style={styles.backRow}
          onPress={() => setSelectedLeagueId(null)}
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
          <Text style={[styles.inviteCodeLabel, { color: colors.textSecondary }]}>INVITE CODE</Text>
          <Text style={[styles.inviteCodeValue, { color: colors.text }]}>{selectedLeague.inviteCode}</Text>
        </View>

        <View style={[styles.leaderboardCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.leaderboardHeader, { borderBottomColor: colors.border }]}>
            <Text style={[styles.leaderboardHeaderText, { color: colors.textSecondary }]}>RANK</Text>
            <Text style={[styles.leaderboardHeaderText, { color: colors.textSecondary, flex: 1, marginLeft: 16 }]}>MEMBER</Text>
            <Text style={[styles.leaderboardHeaderText, { color: colors.textSecondary }]}>THIS WEEK</Text>
          </View>
          {sortedMembers.length === 0 ? (
            <View style={styles.emptyLeagueMembers}>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>No scores this week yet</Text>
            </View>
          ) : sortedMembers.map((entry, index) => {
            const isCurrentUser = entry.userId === user?.userId;
            const emoji = getRankEmoji(entry.rank ?? index + 1);
            return (
              <View
                key={entry.userId}
                style={[
                  styles.leaderboardRow,
                  isCurrentUser && { backgroundColor: Colors.primary + "15" },
                  index < sortedMembers.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border },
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
                onPress={() => setSelectedLeagueId(league.id)}
              >
                <View style={[styles.leagueIcon, { backgroundColor: Colors.secondary }]}>
                  <Feather name="award" size={20} color="#FFFFFF" />
                </View>
                <View style={styles.leagueListInfo}>
                  <Text style={[styles.leagueListName, { color: colors.text }]}>{league.name}</Text>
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

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingTop: topPadding + 16, paddingBottom: Platform.OS === "web" ? 34 : 100 }}
      refreshControl={
        <RefreshControl
          refreshing={false}
          onRefresh={() => {
            refetchGlobal();
            refetchLeagues();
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
      </View>

      <View style={styles.content}>
        {activeTab === "global" ? renderGlobalTab() : renderLeaguesTab()}
      </View>

      <Modal visible={showCreateModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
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
        </View>
      </Modal>

      <Modal visible={showJoinModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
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
        </View>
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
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
  emptyLeagueMembers: {
    padding: 24,
    alignItems: "center",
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
});
