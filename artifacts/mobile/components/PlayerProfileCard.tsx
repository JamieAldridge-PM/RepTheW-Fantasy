import { Feather } from "@expo/vector-icons";
import {
  getGetPlayerCareerStatsQueryKey,
  getPlayerCareerStats,
} from "@workspace/api-client-react";
import { useQuery } from "@tanstack/react-query";
import React from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import Colors from "@/constants/colors";

interface PlayerProfileCardProps {
  visible: boolean;
  playerId: number;
  playerName: string;
  playerTeam: string;
  playerPosition: string;
  onClose: () => void;
}

const STAT_COLS = ["Season", "GP", "PPG", "RPG", "APG", "SPG", "BPG", "FG%"];

function fmt(value: number, decimals = 1): string {
  return value.toFixed(decimals);
}

function fmtPct(value: number | null | undefined): string {
  if (value == null) return "—";
  return (value * 100).toFixed(1) + "%";
}

export default function PlayerProfileCard({
  visible,
  playerId,
  playerName,
  playerTeam,
  playerPosition,
  onClose,
}: PlayerProfileCardProps) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const colors = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();

  const { data: careerStats, isLoading } = useQuery({
    queryKey: getGetPlayerCareerStatsQueryKey(playerId),
    queryFn: ({ signal }) => getPlayerCareerStats(playerId, { signal }),
    enabled: visible && !!playerId,
    staleTime: 5 * 60 * 1000,
  });

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View
          style={[
            styles.header,
            {
              paddingTop: insets.top + 16,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <View style={styles.headerRow}>
            <View style={styles.playerMeta}>
              <Text style={[styles.playerName, { color: colors.text }]}>
                {playerName}
              </Text>
              <View style={styles.badgeRow}>
                <View
                  style={[
                    styles.badge,
                    { backgroundColor: Colors.primary + "22" },
                  ]}
                >
                  <Text style={[styles.badgeText, { color: Colors.primary }]}>
                    {playerPosition}
                  </Text>
                </View>
                <View
                  style={[
                    styles.badge,
                    { backgroundColor: colors.card },
                  ]}
                >
                  <Text style={[styles.badgeText, { color: colors.textSecondary }]}>
                    {playerTeam}
                  </Text>
                </View>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Feather name="x" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
          <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
            CAREER STATS
          </Text>
        </View>

        {isLoading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={Colors.primary} />
            <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
              Loading career stats…
            </Text>
          </View>
        ) : !careerStats || careerStats.length === 0 ? (
          <View style={styles.centered}>
            <Feather name="bar-chart-2" size={36} color={colors.textSecondary} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              No stats available
            </Text>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              Career data isn't available for this player yet.
            </Text>
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.tableWrap}>
              <View
                style={[
                  styles.tableHeaderRow,
                  { backgroundColor: colors.card, borderBottomColor: colors.border },
                ]}
              >
                {STAT_COLS.map((col) => (
                  <Text
                    key={col}
                    style={[
                      styles.headerCell,
                      col === "Season" ? styles.seasonCell : styles.statCell,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {col}
                  </Text>
                ))}
              </View>
              {careerStats.map((row, i) => (
                <View
                  key={row.season}
                  style={[
                    styles.tableRow,
                    {
                      backgroundColor:
                        i % 2 === 0 ? colors.background : colors.card + "88",
                      borderBottomColor: colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.seasonCell,
                      styles.seasonCellText,
                      { color: Colors.primary },
                    ]}
                  >
                    {row.season}
                  </Text>
                  <Text style={[styles.statCell, styles.dataCell, { color: colors.text }]}>
                    {row.gamesPlayed}
                  </Text>
                  <Text style={[styles.statCell, styles.dataCell, { color: colors.text }]}>
                    {fmt(row.pts)}
                  </Text>
                  <Text style={[styles.statCell, styles.dataCell, { color: colors.text }]}>
                    {fmt(row.reb)}
                  </Text>
                  <Text style={[styles.statCell, styles.dataCell, { color: colors.text }]}>
                    {fmt(row.ast)}
                  </Text>
                  <Text style={[styles.statCell, styles.dataCell, { color: colors.text }]}>
                    {fmt(row.stl)}
                  </Text>
                  <Text style={[styles.statCell, styles.dataCell, { color: colors.text }]}>
                    {fmt(row.blk)}
                  </Text>
                  <Text style={[styles.statCell, styles.dataCell, { color: colors.text }]}>
                    {fmtPct(row.fgPct)}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  playerMeta: { flex: 1, gap: 6 },
  playerName: {
    fontSize: 22,
    fontFamily: "PlusJakartaSans_700Bold",
    letterSpacing: -0.3,
  },
  badgeRow: {
    flexDirection: "row",
    gap: 6,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 20,
  },
  badgeText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.3,
  },
  sectionLabel: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1,
    marginTop: 4,
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 32,
    paddingBottom: 60,
  },
  loadingText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
  emptyTitle: {
    fontSize: 18,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
  },
  emptyText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
  },
  tableWrap: {
    marginTop: 8,
  },
  tableHeaderRow: {
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tableRow: {
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerCell: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.5,
  },
  seasonCell: {
    width: 56,
  },
  statCell: {
    flex: 1,
    textAlign: "center",
  },
  seasonCellText: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  dataCell: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
});
