import { Feather } from "@expo/vector-icons";
import {
  ApiError,
  getGetTodayLineupQueryKey,
  getGetTodaySlateQueryKey,
  getTodayLineup,
  getTodaySlate,
  submitLineup,
} from "@workspace/api-client-react";
import type { Player } from "@workspace/api-client-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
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
import PlayerPickerModal from "@/components/PlayerPickerModal";
import { useLockCountdown } from "@/hooks/useLockCountdown";
import {
  type SlotType,
  SLOT_LABEL,
  SLOT_BADGE,
  SLOT_COLOR,
  SLOT_TIER_LABEL,
} from "@/types/slots";

export type { SlotType };

export interface PickSlot {
  slotType: SlotType;
  player: Player | null;
}

const INITIAL_SLOTS: PickSlot[] = [
  { slotType: "guard", player: null },
  { slotType: "post", player: null },
  { slotType: "flex", player: null },
];

export default function PicksScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const colors = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();
  const topPadding = Platform.OS === "web" ? 67 : insets.top;
  const { user } = useUser();
  const qc = useQueryClient();
  const router = useRouter();

  const [slots, setSlots] = useState<PickSlot[]>(INITIAL_SLOTS);
  const [openSlotIdx, setOpenSlotIdx] = useState<number | null>(null);

  const { data: slate, isLoading: slateLoading } = useQuery({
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

  const { data: existingLineup, isLoading: lineupLoading } = useQuery({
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
  });

  const tipOffTimes = slate?.games.map((g) => g.tipOffAt) ?? [];

  const todayTeams = slate
    ? [...new Set(slate.games.flatMap((g) => [g.homeTeam, g.awayTeam]))]
    : [];

  const { isLocked, label: countdownLabel } = useLockCountdown(tipOffTimes);

  const { mutate: submit, isPending: submitting } = useMutation({
    mutationFn: () => {
      const picks = slots.map((s) => {
        const playerTeam = s.player!.team;
        const game = slate!.games.find(
          (g) => g.homeTeam === playerTeam || g.awayTeam === playerTeam
        );
        return {
          playerId: s.player!.id,
          gameId: game?.id ?? slate!.games[0]?.id ?? 0,
          positionSlot: s.slotType,
        };
      });
      return submitLineup({ userId: user!.userId, slateId: slate!.id, picks });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: getGetTodayLineupQueryKey({ userId: user!.userId }) });
    },
    onError: (err: unknown) => {
      const message =
        err instanceof ApiError && err.data?.error
          ? String(err.data.error)
          : "Please try again.";
      Alert.alert("Couldn't submit", message);
    },
  });

  const filledCount = slots.filter((s) => s.player !== null).length;
  const allFilled = filledCount === 3;
  const canSubmit = allFilled && !isLocked;
  const selectedPlayerIds = slots.map((s) => s.player?.id ?? -1).filter((id) => id !== -1);

  const handleSelectPlayer = (player: Player) => {
    if (openSlotIdx === null) return;
    // Capture index before async state update to avoid stale closure
    const filledIdx = openSlotIdx;
    setSlots((prev) => {
      const updated = prev.map((s, i) => (i === filledIdx ? { ...s, player } : s));
      // Auto-advance: find the next empty slot after the one just filled
      const nextEmptyIdx = updated.findIndex((s, i) => i > filledIdx && s.player === null);
      setOpenSlotIdx(nextEmptyIdx !== -1 ? nextEmptyIdx : null);
      return updated;
    });
  };

  const handleRemove = (idx: number) => {
    setSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, player: null } : s)));
  };

  const handleSubmit = () => {
    if (!canSubmit) return;
    Alert.alert(
      "Lock in your lineup?",
      "You won't be able to change your picks after locking.",
      [
        { text: "Not yet", style: "cancel" },
        { text: "Lock it in!", style: "default", onPress: () => submit() },
      ]
    );
  };

  const isLoading = slateLoading || lineupLoading;

  if (isLoading) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  if (existingLineup) {
    return (
      <ScrollView
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={{ paddingTop: topPadding + 16, paddingBottom: Platform.OS === "web" ? 34 : 100 }}
      >
        <View style={styles.header}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>My Picks</Text>
          <Text style={[styles.headerSub, { color: colors.textSecondary }]}>Lineup locked in</Text>
        </View>
        <View style={[styles.lockedBanner, { backgroundColor: "#16A34A" }]}>
          <Feather name="check-circle" size={20} color="#FFFFFF" />
          <View>
            <Text style={styles.lockedTitle}>You're in the game!</Text>
            <Text style={styles.lockedSub}>Your picks are locked. Check the Live tab for your score.</Text>
          </View>
        </View>
        <TouchableOpacity
          style={styles.lockedInButton}
          onPress={() => router.push("/(tabs)/live")}
          activeOpacity={0.85}
        >
          <Feather name="lock" size={18} color="#FFFFFF" />
          <Text style={styles.lockedInButtonText}>Locked In</Text>
        </TouchableOpacity>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>YOUR LINEUP</Text>
        </View>
        {existingLineup.picks.map((pick, i) => {
          const slotType = (pick.positionSlot as SlotType) ?? INITIAL_SLOTS[i]?.slotType ?? "guard";
          const slotColor = SLOT_COLOR[slotType] ?? SLOT_COLOR.guard;
          const slotBadge = SLOT_BADGE[slotType] ?? "?";
          return (
            <View key={i} style={[styles.lockedSlot, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.posBadge, { backgroundColor: slotColor }]}>
                <Text style={styles.posBadgeText}>{slotBadge}</Text>
              </View>
              <View style={styles.slotPlayerInfo}>
                <Text style={[styles.slotPlayerName, { color: colors.text }]}>{pick.player?.name ?? "—"}</Text>
                <Text style={[styles.slotPlayerMeta, { color: colors.textSecondary }]}>
                  {pick.player?.position} · {pick.player?.team}
                </Text>
              </View>
              <Text style={[styles.slotScore, { color: colors.text }]}>
                {pick.fantasyScore !== null ? `${Number(pick.fantasyScore).toFixed(1)} pts` : "—"}
              </Text>
            </View>
          );
        })}
      </ScrollView>
    );
  }

  if (!slate || slate.games.length === 0) {
    return (
      <ScrollView
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={{ paddingTop: topPadding + 16, paddingBottom: Platform.OS === "web" ? 34 : 100 }}
      >
        <View style={styles.header}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>My Picks</Text>
        </View>
        <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="calendar" size={40} color={colors.textSecondary} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>No games today</Text>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            Picks open on game days. Come back when there's a slate.
          </Text>
        </View>
      </ScrollView>
    );
  }

  if (isLocked) {
    return (
      <ScrollView
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={{ paddingTop: topPadding + 16, paddingBottom: Platform.OS === "web" ? 34 : 100 }}
      >
        <View style={styles.header}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>My Picks</Text>
          <Text style={[styles.headerSub, { color: colors.textSecondary }]}>Picks are locked</Text>
        </View>
        <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="lock" size={40} color={colors.textSecondary} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Picks are locked</Text>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            Games are already underway. You can no longer submit a lineup for today. Come back next game day!
          </Text>
        </View>
      </ScrollView>
    );
  }

  return (
    <>
      <ScrollView
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={{ paddingTop: topPadding + 16, paddingBottom: Platform.OS === "web" ? 160 : insets.bottom + 141 }}
      >
        <View style={styles.header}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>My Picks</Text>
          <Text style={[styles.headerSub, { color: colors.textSecondary }]}>
            {filledCount}/3 players selected
          </Text>
        </View>

        {countdownLabel ? (
          <View style={[styles.countdownBar, { backgroundColor: Colors.primary }]}>
            <Feather name="clock" size={14} color="#FFFFFF" />
            <Text style={styles.countdownText}>{countdownLabel}</Text>
          </View>
        ) : null}

        <View style={styles.progressRow}>
          {slots.map((_, i) => (
            <View
              key={i}
              style={[
                styles.progressDot,
                { backgroundColor: i < filledCount ? Colors.primary : colors.border },
              ]}
            />
          ))}
        </View>

        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>LINEUP SLOTS</Text>
          <Text style={[styles.sectionHint, { color: colors.textSecondary }]}>Tap to pick a player</Text>
        </View>

        {slots.map((slot, idx) => {
          const slotColor = SLOT_COLOR[slot.slotType];
          const isFocused = openSlotIdx === idx;
          return (
            <TouchableOpacity
              key={idx}
              style={[
                styles.slot,
                {
                  backgroundColor: colors.card,
                  borderColor: slot.player
                    ? slotColor
                    : isFocused
                    ? slotColor
                    : colors.border,
                },
              ]}
              onPress={() => setOpenSlotIdx(idx)}
              activeOpacity={0.75}
            >
              <View style={[styles.posBadge, { backgroundColor: slotColor }]}>
                <Text style={styles.posBadgeText}>{SLOT_BADGE[slot.slotType]}</Text>
              </View>

              {slot.player ? (
                <>
                  <View style={styles.slotPlayerInfo}>
                    <Text style={[styles.slotPlayerName, { color: colors.text }]}>{slot.player.name}</Text>
                    <Text style={[styles.slotPlayerMeta, { color: colors.textSecondary }]}>
                      {slot.player.position} · {slot.player.team}
                      {slot.player.tier != null ? ` · T${slot.player.tier}` : ""}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={(e) => { e.stopPropagation(); handleRemove(idx); }}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Feather name="x-circle" size={20} color={colors.textSecondary} />
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <View style={styles.emptySlotContent}>
                    <Text style={[styles.slotEmpty, { color: colors.text }]}>
                      {SLOT_LABEL[slot.slotType]}
                    </Text>
                    <Text style={[styles.slotTierRule, { color: slotColor }]}>
                      {SLOT_TIER_LABEL[slot.slotType]}
                    </Text>
                  </View>
                  <Feather name="plus-circle" size={20} color={slotColor} />
                </>
              )}
            </TouchableOpacity>
          );
        })}

        <View style={[styles.scoringCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.scoringTitle, { color: colors.textSecondary }]}>SCORING GUIDE</Text>
          <View style={styles.scoringGrid}>
            {[
              ["PTS", "1.0"],
              ["REB", "1.2"],
              ["AST", "1.5"],
              ["STL", "2.0"],
              ["BLK", "2.0"],
              ["TOV", "-1.0"],
            ].map(([stat, pts]) => (
              <View key={stat} style={styles.scoringItem}>
                <Text style={[styles.scoringStat, { color: colors.text }]}>{stat}</Text>
                <Text style={[styles.scoringPts, { color: Number(pts) < 0 ? Colors.secondary : Colors.primary }]}>
                  {Number(pts) > 0 ? "+" : ""}{pts}
                </Text>
              </View>
            ))}
          </View>
          <Text style={[styles.scoringBonus, { color: colors.textSecondary }]}>
            +3 bonus for a double-double
          </Text>
        </View>
      </ScrollView>

      <View style={[styles.submitBar, { backgroundColor: colors.background, borderTopColor: colors.border, paddingBottom: 12, bottom: Platform.OS === "web" ? 84 : insets.bottom + 49 }]}>
        <TouchableOpacity
          style={[styles.submitButton, !canSubmit && styles.submitButtonDisabled]}
          onPress={handleSubmit}
          disabled={!canSubmit || submitting}
          activeOpacity={0.87}
        >
          {submitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <Feather name="lock" size={18} color="#FFFFFF" />
              <Text style={styles.submitText}>
                {allFilled ? "Lock In My Lineup" : `Select ${3 - filledCount} more player${3 - filledCount !== 1 ? "s" : ""}`}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {openSlotIdx !== null && (
        <PlayerPickerModal
          visible
          slotType={slots[openSlotIdx]!.slotType}
          selectedPlayerIds={selectedPlayerIds}
          todayTeams={todayTeams}
          onSelect={handleSelectPlayer}
          onClose={() => setOpenSlotIdx(null)}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    paddingHorizontal: 20,
    marginBottom: 16,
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
  countdownBar: {
    marginHorizontal: 20,
    marginBottom: 16,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  countdownText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  progressRow: {
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  progressDot: {
    flex: 1,
    height: 4,
    borderRadius: 2,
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
  slot: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 20,
    marginBottom: 10,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1.5,
  },
  posBadge: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  posBadgeText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
  },
  slotPlayerInfo: { flex: 1 },
  slotPlayerName: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  slotPlayerMeta: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 1,
  },
  emptySlotContent: {
    flex: 1,
    gap: 2,
  },
  slotEmpty: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  slotTierRule: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
  },
  slotScore: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
  },
  scoringCard: {
    marginHorizontal: 20,
    marginTop: 8,
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  scoringTitle: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1,
  },
  scoringGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  scoringItem: {
    width: "30%",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  scoringStat: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  scoringPts: {
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  scoringBonus: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    fontStyle: "italic",
  },
  submitBar: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  submitButton: {
    backgroundColor: Colors.primary,
    borderRadius: 14,
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  submitButtonDisabled: {
    opacity: 0.5,
  },
  submitText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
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
  lockedBanner: {
    marginHorizontal: 20,
    borderRadius: 14,
    padding: 16,
    flexDirection: "row",
    gap: 14,
    alignItems: "flex-start",
    marginBottom: 20,
  },
  lockedTitle: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  lockedSub: {
    color: "rgba(255,255,255,0.75)",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
    lineHeight: 18,
  },
  lockedInButton: {
    marginHorizontal: 20,
    marginBottom: 20,
    borderRadius: 14,
    backgroundColor: "#16A34A",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
  },
  lockedInButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  lockedSlot: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 20,
    marginBottom: 10,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
});
