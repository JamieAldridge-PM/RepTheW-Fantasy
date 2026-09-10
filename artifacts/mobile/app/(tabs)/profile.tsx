import React, { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useColorScheme,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";

import Colors from "@/constants/colors";
import { useUser } from "@/contexts/UserContext";
import {
  ApiError,
  useGetProfileStats,
  useGetLineupHistory,
  useGetMyFuturesPicks,
  useUpdateGlobalOptIn,
  useUpdateUsername,
} from "@workspace/api-client-react";
import { MiniSparkline } from "@/components/MiniSparkline";
import {
  isValidUsername,
  normalizeUsername,
  USERNAME_ERROR,
} from "@/lib/username";

function computeStreak(history: Array<{ totalScore: string | null }>): number {
  let streak = 0;
  for (const entry of history) {
    const score = parseFloat(entry.totalScore ?? "0");
    if (score > 0) {
      streak++;
    } else {
      break;
    }
  }
  return streak;
}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr + "T00:00:00");
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export default function ProfileScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const colors = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();
  const topPadding = Platform.OS === "web" ? 67 : insets.top;
  const { user, logout, updateGlobalOptIn, updateUsername: updateSessionUsername } = useUser();

  const [optInPending, setOptInPending] = useState(false);
  const [isEditingUsername, setIsEditingUsername] = useState(false);
  const [usernameDraft, setUsernameDraft] = useState("");
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const { mutate: patchOptIn } = useUpdateGlobalOptIn();
  const { mutate: patchUsername, isPending: usernamePending } = useUpdateUsername();

  const { data: profileStats, isLoading: statsLoading } = useGetProfileStats(
    user?.userId ?? 0,
    { query: { enabled: !!user } }
  );

  const { data: history, isLoading: historyLoading } = useGetLineupHistory(
    { userId: user?.userId ?? 0 },
    { query: { enabled: !!user } }
  );

  const { data: myFuturesPicks, isLoading: futuresPicksLoading } = useGetMyFuturesPicks({
    query: { enabled: !!user },
  });

  const handleOptInToggle = (value: boolean) => {
    setOptInPending(true);
    patchOptIn(
      { data: { optIn: value } },
      {
        onSuccess: (updated) => {
          updateGlobalOptIn(updated.globalOptIn);
        },
        onError: () => {
          Alert.alert("Error", "Could not update your global pool setting. Please try again.");
        },
        onSettled: () => setOptInPending(false),
      }
    );
  };

  const openUsernameEditor = () => {
    setUsernameDraft(user?.username ?? "");
    setUsernameError(null);
    setIsEditingUsername(true);
  };

  const closeUsernameEditor = () => {
    if (usernamePending) return;
    setIsEditingUsername(false);
    setUsernameError(null);
  };

  const handleUsernameChange = (value: string) => {
    setUsernameDraft(normalizeUsername(value));
    setUsernameError(null);
  };

  const saveUsername = () => {
    const username = usernameDraft.trim().toLowerCase();
    if (!isValidUsername(username)) {
      setUsernameError(USERNAME_ERROR);
      return;
    }

    patchUsername(
      { data: { username } },
      {
        onSuccess: (updated) => {
          updateSessionUsername(updated.username);
          setIsEditingUsername(false);
          setUsernameError(null);
        },
        onError: (error) => {
          if (error instanceof ApiError && error.status === 409) {
            setUsernameError("That username is already taken.");
          } else {
            setUsernameError("Could not update your username. Please try again.");
          }
        },
      }
    );
  };

  const initial = user?.username?.[0]?.toUpperCase() ?? "?";

  const totalScore = history
    ? history.reduce((sum, entry) => sum + parseFloat(entry.totalScore ?? "0"), 0)
    : 0;

  const allTimeRank = profileStats?.allTimeRank ?? null;

  const streak = history ? computeStreak(history) : 0;

  const leagueWins = profileStats?.leagueWins ?? 0;
  const leagueLosses = profileStats?.leagueLosses ?? 0;

  const handleLogout = () => {
    if (Platform.OS === "web") {
      logout();
      return;
    }
    Alert.alert(
      "Sign Out?",
      "You'll need to sign in again to access your picks and leagues.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Sign Out", style: "destructive", onPress: logout },
      ]
    );
  };

  const isLoading = statsLoading || historyLoading;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingTop: topPadding + 16, paddingBottom: Platform.OS === "web" ? 34 : 100 }}
    >
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Profile</Text>
      </View>

      <View style={[styles.profileCard, { backgroundColor: Colors.secondary }]}>
        <View style={styles.avatarCircle}>
          <Text style={styles.avatarInitial}>{initial}</Text>
        </View>
        <View style={styles.profileNameRow}>
          <Text style={styles.profileName}>{user?.username ?? "Fan"}</Text>
          <TouchableOpacity
            style={styles.editUsernameButton}
            onPress={openUsernameEditor}
            accessibilityRole="button"
            accessibilityLabel="Edit username"
            activeOpacity={0.75}
          >
            <Feather name="edit-2" size={15} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
        <Text style={styles.profileSub}>
          {history && history.length > 0
            ? `${history.length} day${history.length !== 1 ? "s" : ""} of picks`
            : "Start making picks to build your record"}
        </Text>
      </View>

      <View style={styles.statsRow}>
        {[
          {
            label: "Total Pts",
            value: isLoading ? null : totalScore.toFixed(1),
          },
          {
            label: "All-Time Rank",
            value: isLoading ? null : allTimeRank ? `#${allTimeRank}` : "—",
          },
          {
            label: "Streak",
            value: isLoading ? null : streak > 0 ? `${streak}🔥` : "0",
          },
        ].map((stat, i) => (
          <View key={i} style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {isLoading || stat.value === null ? (
              <ActivityIndicator color={Colors.primary} size="small" />
            ) : (
              <Text style={[styles.statValue, { color: colors.text }]}>{stat.value}</Text>
            )}
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>{stat.label}</Text>
          </View>
        ))}
      </View>

      {(leagueWins > 0 || leagueLosses > 0) && (
        <View style={[styles.wlCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.wlTitle, { color: colors.textSecondary }]}>LEAGUE RECORD (ALL-TIME)</Text>
          <View style={styles.wlRow}>
            <View style={styles.wlStat}>
              <Text style={[styles.wlValue, { color: Colors.primary }]}>{leagueWins}</Text>
              <Text style={[styles.wlLabel, { color: colors.textSecondary }]}>Wins</Text>
            </View>
            <View style={[styles.wlDivider, { backgroundColor: colors.border }]} />
            <View style={styles.wlStat}>
              <Text style={[styles.wlValue, { color: colors.text }]}>{leagueLosses}</Text>
              <Text style={[styles.wlLabel, { color: colors.textSecondary }]}>Losses</Text>
            </View>
            <View style={[styles.wlDivider, { backgroundColor: colors.border }]} />
            <View style={styles.wlStat}>
              <Text style={[styles.wlValue, { color: colors.text }]}>
                {leagueWins + leagueLosses > 0
                  ? `${Math.round((leagueWins / (leagueWins + leagueLosses)) * 100)}%`
                  : "—"}
              </Text>
              <Text style={[styles.wlLabel, { color: colors.textSecondary }]}>Win Rate</Text>
            </View>
          </View>
        </View>
      )}

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>PICK HISTORY</Text>

        {historyLoading ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <ActivityIndicator color={Colors.primary} />
          </View>
        ) : !history || history.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="clock" size={32} color={colors.textSecondary} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No picks yet</Text>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              Your pick history will appear here once you submit your first lineup.
            </Text>
          </View>
        ) : (
          <View style={[styles.historyList, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {history.map((entry, index) => {
              const score = parseFloat(entry.totalScore ?? "0");
              const hasScore = score > 0;
              return (
                <View
                  key={entry.lineupId}
                  style={[
                    styles.historyRow,
                    index < history.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border },
                  ]}
                >
                  <View style={styles.historyLeft}>
                    <Text style={[styles.historyDate, { color: colors.text }]}>
                      {formatDate(entry.gameDate)}
                    </Text>
                    <Text style={[styles.historyPickCount, { color: colors.textSecondary }]} numberOfLines={1}>
                      {entry.picks.length > 0
                        ? entry.picks.slice(0, 3).map(p => p.playerName.split(" ").pop()).join(", ") + (entry.picks.length > 3 ? "..." : "")
                        : `${entry.picks.length} picks`}
                    </Text>
                  </View>
                  <View style={styles.historyRight}>
                    <Text style={[
                      styles.historyScore,
                      { color: hasScore ? Colors.primary : colors.textSecondary }
                    ]}>
                      {hasScore ? score.toFixed(1) : "—"}
                    </Text>
                    <Text style={[styles.historyScoreLabel, { color: colors.textSecondary }]}>pts</Text>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>FUTURES PICKS</Text>

        {futuresPicksLoading ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <ActivityIndicator color={Colors.primary} />
          </View>
        ) : !myFuturesPicks || myFuturesPicks.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="trending-up" size={32} color={colors.textSecondary} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No futures picks yet</Text>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              Lock in season-long predictions in the Ranks tab.
            </Text>
          </View>
        ) : (
          <View style={[styles.futuresList, { borderColor: colors.border }]}>
            {myFuturesPicks.map((pick, index) => {
              const movement = pick.currentProb - pick.probAtLock;
              const movementPos = movement > 0;
              return (
                <View
                  key={pick.id}
                  style={[
                    styles.futuresRow,
                    { backgroundColor: colors.card },
                    index < myFuturesPicks.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border },
                  ]}
                >
                  <View style={styles.futuresRowLeft}>
                    <View style={styles.futuresRowTitleRow}>
                      <Text style={[styles.futuresMarketName, { color: colors.textSecondary }]} numberOfLines={1}>
                        {pick.marketTitle}
                      </Text>
                      {pick.isResolved !== null && pick.isResolved && (
                        <View style={[
                          styles.resolvedBadge,
                          { backgroundColor: pick.isCorrect ? "#22C55E20" : "#EF444420" }
                        ]}>
                          <Feather
                            name={pick.isCorrect ? "check-circle" : "x-circle"}
                            size={11}
                            color={pick.isCorrect ? "#22C55E" : "#EF4444"}
                          />
                          <Text style={[
                            styles.resolvedBadgeText,
                            { color: pick.isCorrect ? "#22C55E" : "#EF4444" }
                          ]}>
                            {pick.isCorrect ? "Correct" : "Incorrect"}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={[styles.futuresCandidateName, { color: colors.text }]} numberOfLines={1}>
                      {pick.candidateName}
                    </Text>
                    {pick.candidateTeam && (
                      <Text style={[styles.futuresCandidateTeam, { color: colors.textSecondary }]}>
                        {pick.candidateTeam}
                      </Text>
                    )}
                  </View>
                  <View style={styles.futuresRowRight}>
                    {pick.history && pick.history.length >= 2 && (
                      <MiniSparkline
                        history={pick.history}
                        color={movementPos ? "#22C55E" : movement < 0 ? "#EF4444" : Colors.primary}
                        width={56}
                        height={20}
                      />
                    )}
                    <Text style={[styles.futuresCurrentProb, { color: Colors.primary }]}>
                      {pick.currentProb}%
                    </Text>
                    {movement !== 0 && (
                      <View style={styles.futuresMovement}>
                        <Feather
                          name={movementPos ? "arrow-up" : "arrow-down"}
                          size={11}
                          color={movementPos ? "#22C55E" : "#EF4444"}
                        />
                        <Text style={[
                          styles.futuresMovementText,
                          { color: movementPos ? "#22C55E" : "#EF4444" }
                        ]}>
                          {Math.abs(movement)}%
                        </Text>
                      </View>
                    )}
                    <Text style={[styles.futuresLockedAt, { color: colors.textSecondary }]}>
                      Locked {pick.probAtLock}%
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>

      <View style={[styles.settingsRow, { borderColor: colors.border }]}>
        <Feather name="globe" size={18} color={colors.text} />
        <View style={styles.settingsRowText}>
          <Text style={[styles.settingsText, { color: colors.text }]}>Enter global pool each slate</Text>
          <Text style={[styles.settingsSubText, { color: colors.textSecondary }]}>
            {user?.globalOptIn ?? true ? "You'll compete globally when you submit a lineup" : "You won't enter the ranked global pool"}
          </Text>
        </View>
        {optInPending ? (
          <ActivityIndicator size="small" color={Colors.primary} />
        ) : (
          <Switch
            value={user?.globalOptIn ?? true}
            onValueChange={handleOptInToggle}
            trackColor={{ false: colors.border, true: Colors.primary }}
            thumbColor="#FFFFFF"
          />
        )}
      </View>

      <TouchableOpacity
        style={[styles.settingsRow, { borderColor: colors.border, borderTopWidth: 0 }]}
        onPress={handleLogout}
      >
        <Feather name="log-out" size={18} color={Colors.primary} />
        <Text style={[styles.settingsText, { color: Colors.primary }]}>Sign Out</Text>
      </TouchableOpacity>

      <Modal
        visible={isEditingUsername}
        transparent
        animationType="fade"
        onRequestClose={closeUsernameEditor}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={[styles.usernameModal, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleGroup}>
                <Text style={[styles.modalTitle, { color: colors.text }]}>Edit username</Text>
                <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>
                  This is how other players will see you.
                </Text>
              </View>
              <TouchableOpacity
                onPress={closeUsernameEditor}
                disabled={usernamePending}
                accessibilityRole="button"
                accessibilityLabel="Close username editor"
                style={styles.modalClose}
              >
                <Feather name="x" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>USERNAME</Text>
            <TextInput
              value={usernameDraft}
              onChangeText={handleUsernameChange}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={20}
              placeholder="your_username"
              placeholderTextColor={colors.textSecondary}
              editable={!usernamePending}
              selectTextOnFocus
              style={[
                styles.usernameInput,
                {
                  color: colors.text,
                  borderColor: usernameError ? Colors.primary : colors.border,
                  backgroundColor: colors.background,
                },
              ]}
              accessibilityLabel="Username"
              onSubmitEditing={saveUsername}
            />
            <View style={styles.inputMeta}>
              <Text style={[styles.inputHelp, { color: usernameError ? Colors.primary : colors.textSecondary }]}>
                {usernameError ?? "Lowercase letters, numbers, and underscores only."}
              </Text>
              <Text style={[styles.characterCount, { color: colors.textSecondary }]}>
                {usernameDraft.length}/20
              </Text>
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalButton, styles.cancelButton, { borderColor: colors.border }]}
                onPress={closeUsernameEditor}
                disabled={usernamePending}
              >
                <Text style={[styles.cancelButtonText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalButton,
                  styles.saveButton,
                  (usernamePending || usernameDraft.trim() === user?.username) && styles.modalButtonDisabled,
                ]}
                onPress={saveUsername}
                disabled={usernamePending || usernameDraft.trim() === user?.username}
              >
                {usernamePending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveButtonText}>Save username</Text>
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
  },
  headerTitle: {
    fontSize: 28,
    fontFamily: "PlusJakartaSans_700Bold",
    letterSpacing: -0.5,
  },
  profileCard: {
    marginHorizontal: 20,
    borderRadius: 20,
    padding: 28,
    alignItems: "center",
    gap: 8,
    marginBottom: 16,
  },
  avatarCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "rgba(255,255,255,0.15)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  avatarInitial: {
    color: "#FFFFFF",
    fontSize: 32,
    fontFamily: "Inter_700Bold",
  },
  profileName: {
    color: "#FFFFFF",
    fontSize: 22,
    fontFamily: "PlusJakartaSans_700Bold",
  },
  profileNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  editUsernameButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  profileSub: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  statsRow: {
    flexDirection: "row",
    marginHorizontal: 20,
    gap: 10,
    marginBottom: 16,
  },
  statCard: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
    alignItems: "center",
    minHeight: 68,
    justifyContent: "center",
  },
  statValue: {
    fontSize: 18,
    fontFamily: "PlusJakartaSans_700Bold",
  },
  statLabel: {
    fontSize: 10,
    fontFamily: "Inter_500Medium",
    letterSpacing: 0.3,
    marginTop: 2,
    textAlign: "center",
  },
  wlCard: {
    marginHorizontal: 20,
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 20,
  },
  wlTitle: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.5,
    marginBottom: 12,
  },
  wlRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  wlStat: {
    flex: 1,
    alignItems: "center",
  },
  wlValue: {
    fontSize: 24,
    fontFamily: "PlusJakartaSans_700Bold",
  },
  wlLabel: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  wlDivider: {
    width: 1,
    height: 40,
    marginHorizontal: 8,
  },
  section: {
    marginHorizontal: 20,
    marginBottom: 20,
  },
  sectionTitle: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1,
    marginBottom: 10,
  },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 24,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  emptyText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 18,
  },
  historyList: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  historyRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  historyLeft: { flex: 1 },
  historyDate: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  historyPickCount: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  historyRight: {
    alignItems: "flex-end",
  },
  historyScore: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
  },
  historyScoreLabel: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  settingsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 20,
    paddingVertical: 16,
    borderTopWidth: 1,
  },
  settingsRowText: {
    flex: 1,
    gap: 2,
  },
  settingsText: {
    fontSize: 16,
    fontFamily: "Inter_500Medium",
  },
  settingsSubText: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    padding: 20,
  },
  usernameModal: {
    borderRadius: 20,
    padding: 20,
    gap: 10,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    marginBottom: 8,
  },
  modalTitleGroup: {
    flex: 1,
    gap: 4,
  },
  modalTitle: {
    fontSize: 22,
    fontFamily: "PlusJakartaSans_700Bold",
  },
  modalSubtitle: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
  },
  modalClose: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  inputLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1,
  },
  usernameInput: {
    height: 52,
    borderRadius: 12,
    borderWidth: 1.5,
    paddingHorizontal: 14,
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  inputMeta: {
    flexDirection: "row",
    gap: 8,
    minHeight: 34,
  },
  inputHelp: {
    flex: 1,
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    lineHeight: 17,
  },
  characterCount: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  modalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
  modalButton: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelButton: {
    borderWidth: 1,
  },
  saveButton: {
    backgroundColor: Colors.primary,
  },
  modalButtonDisabled: {
    opacity: 0.45,
  },
  cancelButtonText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  saveButtonText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  futuresList: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  futuresRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  futuresRowLeft: {
    flex: 1,
    gap: 2,
  },
  futuresRowTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  futuresMarketName: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  resolvedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  resolvedBadgeText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  futuresCandidateName: {
    fontSize: 15,
    fontFamily: "Inter_700Bold",
  },
  futuresCandidateTeam: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  futuresRowRight: {
    alignItems: "flex-end",
    gap: 2,
  },
  futuresCurrentProb: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
  },
  futuresMovement: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  futuresMovementText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  futuresLockedAt: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
});
