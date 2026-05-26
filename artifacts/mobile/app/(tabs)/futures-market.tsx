import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  useColorScheme,
  Platform,
  Modal,
  ActivityIndicator,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import Colors from "@/constants/colors";
import { useUser } from "@/contexts/UserContext";
import {
  useGetFuturesMarketCandidates,
  useLockFuturesPick,
  useGetFuturesMarkets,
} from "@workspace/api-client-react";
import type { FuturesCandidate } from "@workspace/api-client-react";
import { MiniSparkline } from "@/components/MiniSparkline";
import { useFeatureFlags } from "@/contexts/FeatureFlagsContext";

function ProbabilityBar({
  probability,
  color,
}: {
  probability: number;
  color: string;
}) {
  return (
    <View style={styles.probBarContainer}>
      <View style={[styles.probBarFill, { width: `${Math.min(probability, 100)}%`, backgroundColor: color }]} />
    </View>
  );
}

function LockConfirmModal({
  visible,
  candidate,
  onCancel,
  onConfirm,
  isLoading,
  isDark,
}: {
  visible: boolean;
  candidate: FuturesCandidate | null;
  onCancel: () => void;
  onConfirm: () => void;
  isLoading: boolean;
  isDark: boolean;
}) {
  const colors = isDark ? Colors.dark : Colors.light;

  if (!candidate) return null;

  return (
    <Modal visible={visible} transparent animationType="slide">
      <View style={styles.modalOverlay}>
        <View style={[styles.modalSheet, { backgroundColor: colors.card }]}>
          <View style={styles.modalHeader}>
            <View style={[styles.lockIconCircle, { backgroundColor: Colors.primary + "20" }]}>
              <Feather name="lock" size={24} color={Colors.primary} />
            </View>
          </View>

          <Text style={[styles.modalTitle, { color: colors.text }]}>Lock in your pick?</Text>
          <Text style={[styles.modalSub, { color: colors.textSecondary }]}>
            This pick cannot be changed once confirmed. Choose carefully.
          </Text>

          <View style={[styles.candidateConfirmCard, { backgroundColor: isDark ? Colors.darkBg : "#F8F9FA", borderColor: colors.border }]}>
            <Text style={[styles.candidateConfirmName, { color: colors.text }]}>{candidate.name}</Text>
            {(candidate.team || candidate.position) && (
              <Text style={[styles.candidateConfirmSub, { color: colors.textSecondary }]}>
                {[candidate.position, candidate.team].filter(Boolean).join(" · ")}
              </Text>
            )}
            <View style={styles.candidateConfirmProb}>
              <Text style={[styles.candidateConfirmProbLabel, { color: colors.textSecondary }]}>Current probability</Text>
              <Text style={[styles.candidateConfirmProbValue, { color: Colors.primary }]}>
                {candidate.probability}%
              </Text>
            </View>
          </View>

          <View style={[styles.warningBox, { backgroundColor: "#FFF3CD", borderColor: "#FFEEBA" }]}>
            <Feather name="alert-triangle" size={14} color="#856404" />
            <Text style={styles.warningText}>
              Season-long futures picks are permanent and cannot be changed after confirmation.
            </Text>
          </View>

          <View style={styles.modalActions}>
            <TouchableOpacity
              style={[styles.modalBtn, { borderWidth: 1, borderColor: colors.border }]}
              onPress={onCancel}
              disabled={isLoading}
            >
              <Text style={[styles.modalBtnText, { color: colors.text }]}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modalBtn, { backgroundColor: Colors.primary }]}
              onPress={onConfirm}
              disabled={isLoading}
            >
              {isLoading ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={[styles.modalBtnText, { color: "#FFFFFF" }]}>Confirm Pick</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export default function FuturesMarketScreen() {
  const { marketId, marketTitle } = useLocalSearchParams<{ marketId: string; marketTitle: string }>();
  const router = useRouter();
  const colorScheme = useColorScheme();
  const { flags } = useFeatureFlags();

  if (!flags.futures_enabled) {
    router.replace("/(tabs)/");
    return null;
  }
  const isDark = colorScheme === "dark";
  const colors = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();
  const { user } = useUser();

  const [selectedCandidate, setSelectedCandidate] = useState<FuturesCandidate | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);

  const mid = parseInt(marketId ?? "0");

  const { data: marketDetail, isLoading, refetch } = useGetFuturesMarketCandidates(mid, {
    query: { enabled: !!mid && !!user },
  });

  const { refetch: refetchMarkets } = useGetFuturesMarkets({
    query: { enabled: false },
  });

  const lockMutation = useLockFuturesPick();

  const handleLockPress = useCallback((candidate: FuturesCandidate) => {
    if (marketDetail?.userPickCandidateId) return;
    setSelectedCandidate(candidate);
    setShowConfirm(true);
  }, [marketDetail?.userPickCandidateId]);

  const handleConfirm = useCallback(async () => {
    if (!selectedCandidate || !mid) return;
    try {
      await lockMutation.mutateAsync({ marketId: mid, data: { candidateId: selectedCandidate.id } });
      setShowConfirm(false);
      setSelectedCandidate(null);
      await Promise.all([refetch(), refetchMarkets()]);
    } catch (err: unknown) {
      setShowConfirm(false);
      const message = err instanceof Error ? err.message : "Failed to lock your pick. Please try again.";
      Alert.alert("Error", message);
    }
  }, [selectedCandidate, mid, lockMutation, refetch, refetchMarkets]);

  const topPadding = Platform.OS === "web" ? 67 : insets.top;
  const userPicked = !!marketDetail?.userPickCandidateId;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingTop: topPadding + 16, paddingBottom: Platform.OS === "web" ? 34 : 100 }}
    >
      <TouchableOpacity style={styles.backRow} onPress={() => router.push({ pathname: "/(tabs)/leaderboard", params: { tab: "futures" } })}>
        <Feather name="arrow-left" size={18} color={colors.textSecondary} />
        <Text style={[styles.backText, { color: colors.textSecondary }]}>Futures</Text>
      </TouchableOpacity>

      <View style={styles.pageHeader}>
        <Text style={[styles.pageTitle, { color: colors.text }]}>{marketTitle ?? marketDetail?.market.title ?? ""}</Text>
        {marketDetail?.market.description && (
          <Text style={[styles.pageDesc, { color: colors.textSecondary }]}>{marketDetail.market.description}</Text>
        )}
      </View>

      {userPicked && (
        <View style={[styles.pickedBanner, { backgroundColor: Colors.primary + "20", borderColor: Colors.primary + "40" }]}>
          <Feather name="check-circle" size={16} color={Colors.primary} />
          <Text style={[styles.pickedBannerText, { color: Colors.primary }]}>
            You've locked your pick for this market
          </Text>
        </View>
      )}

      {isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator color={Colors.primary} />
        </View>
      ) : !marketDetail || marketDetail.candidates.length === 0 ? (
        <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="inbox" size={40} color={colors.textSecondary} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>No candidates yet</Text>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            Probabilities haven't been set for this market yet.
          </Text>
        </View>
      ) : (
        <View style={[styles.candidatesCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {marketDetail.candidates.map((candidate, index) => {
            const isUserPick = candidate.isUserPick;
            const isLast = index === marketDetail.candidates.length - 1;
            return (
              <View key={candidate.id}>
                <View
                  style={[
                    styles.candidateRow,
                    isUserPick && { backgroundColor: Colors.primary + "10" },
                  ]}
                >
                  <View style={styles.candidateRankBadge}>
                    <Text style={[styles.candidateRank, { color: colors.textSecondary }]}>
                      {index + 1}
                    </Text>
                  </View>

                  <View style={styles.candidateInfo}>
                    <View style={styles.candidateNameRow}>
                      <Text style={[styles.candidateName, { color: isUserPick ? Colors.primary : colors.text }]} numberOfLines={1}>
                        {candidate.name}
                      </Text>
                      {isUserPick && (
                        <View style={[styles.yourPickBadge, { backgroundColor: Colors.primary }]}>
                          <Text style={styles.yourPickBadgeText}>Your pick</Text>
                        </View>
                      )}
                    </View>
                    {(candidate.team || candidate.position) && (
                      <Text style={[styles.candidateSub, { color: colors.textSecondary }]}>
                        {[candidate.position, candidate.team].filter(Boolean).join(" · ")}
                      </Text>
                    )}
                    <ProbabilityBar
                      probability={candidate.probability}
                      color={isUserPick ? Colors.primary : Colors.secondary}
                    />
                  </View>

                  <View style={styles.candidateRight}>
                    <Text style={[styles.candidateProb, { color: isUserPick ? Colors.primary : colors.text }]}>
                      {candidate.probability}%
                    </Text>
                    {!userPicked ? (
                      <TouchableOpacity
                        style={[styles.lockBtn, { backgroundColor: Colors.primary }]}
                        onPress={() => handleLockPress(candidate)}
                      >
                        <Feather name="lock" size={12} color="#FFFFFF" />
                        <Text style={styles.lockBtnText}>Pick</Text>
                      </TouchableOpacity>
                    ) : isUserPick ? (
                      <View style={[styles.lockedCheckBtn, { backgroundColor: Colors.primary + "20" }]}>
                        <Feather name="check" size={14} color={Colors.primary} />
                      </View>
                    ) : (
                      <View style={[styles.lockBtn, { backgroundColor: colors.border, opacity: 0.5 }]}>
                        <Feather name="lock" size={12} color={colors.textSecondary} />
                      </View>
                    )}
                  </View>
                </View>
                {!isLast && <View style={[styles.divider, { backgroundColor: colors.border }]} />}
              </View>
            );
          })}
        </View>
      )}

      <LockConfirmModal
        visible={showConfirm}
        candidate={selectedCandidate}
        onCancel={() => { setShowConfirm(false); setSelectedCandidate(null); }}
        onConfirm={handleConfirm}
        isLoading={lockMutation.isPending}
        isDark={isDark}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  backRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 20,
    marginBottom: 16,
  },
  backText: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  pageHeader: {
    paddingHorizontal: 20,
    marginBottom: 20,
    gap: 4,
  },
  pageTitle: {
    fontSize: 26,
    fontFamily: "PlusJakartaSans_700Bold",
    letterSpacing: -0.5,
  },
  pageDesc: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    lineHeight: 20,
  },
  pickedBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 20,
    marginBottom: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  pickedBannerText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  centerContainer: {
    padding: 60,
    alignItems: "center",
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
  candidatesCard: {
    marginHorizontal: 20,
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  candidateRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 10,
  },
  candidateRankBadge: {
    width: 24,
    alignItems: "center",
  },
  candidateRank: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  candidateInfo: {
    flex: 1,
    gap: 4,
  },
  candidateNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  candidateName: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    flex: 1,
  },
  yourPickBadge: {
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  yourPickBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  candidateSub: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
  },
  probBarContainer: {
    height: 4,
    backgroundColor: "rgba(0,0,0,0.08)",
    borderRadius: 2,
    marginTop: 2,
    overflow: "hidden",
  },
  probBarFill: {
    height: 4,
    borderRadius: 2,
  },
  candidateRight: {
    alignItems: "center",
    gap: 6,
    minWidth: 50,
  },
  candidateProb: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    textAlign: "right",
  },
  lockBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
  },
  lockBtnText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  lockedCheckBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  divider: {
    height: 1,
    marginLeft: 50,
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
  modalHeader: {
    alignItems: "center",
  },
  lockIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  modalTitle: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  modalSub: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    lineHeight: 20,
    textAlign: "center",
    marginTop: -8,
  },
  candidateConfirmCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    gap: 4,
  },
  candidateConfirmName: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
  },
  candidateConfirmSub: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
  },
  candidateConfirmProb: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 8,
  },
  candidateConfirmProbLabel: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
  },
  candidateConfirmProbValue: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
  },
  warningBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  warningText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: "#856404",
    lineHeight: 18,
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
