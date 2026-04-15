import { Feather } from "@expo/vector-icons";
import { getGetPlayersQueryKey, getPlayers } from "@workspace/api-client-react";
import type { Player } from "@workspace/api-client-react";
import { useQuery } from "@tanstack/react-query";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import Colors from "@/constants/colors";
import PlayerProfileCard from "@/components/PlayerProfileCard";

interface PlayerPickerModalProps {
  visible: boolean;
  position: "G" | "F" | "FLEX";
  selectedPlayerIds: number[];
  todayTeams?: string[];
  onSelect: (player: Player) => void;
  onClose: () => void;
}

const POSITION_LABELS: Record<string, string> = {
  G: "Guard",
  F: "Forward",
  C: "Center",
  FLEX: "Wild Card",
};

const TEAM_COLORS: Record<string, string> = {
  ATL: "#C8102E",
  CHI: "#FF0000",
  CON: "#0E3F6E",
  DAL: "#C4D600",
  IND: "#FFD200",
  LV: "#9B1B30",
  LA: "#6BACD0",
  MIN: "#266092",
  NY: "#003DA5",
  PHX: "#CB6015",
  SEA: "#2C5234",
  WAS: "#002B5C",
};

export default function PlayerPickerModal({
  visible,
  position,
  selectedPlayerIds,
  todayTeams,
  onSelect,
  onClose,
}: PlayerPickerModalProps) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const colors = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState("");
  const [profilePlayer, setProfilePlayer] = useState<Player | null>(null);

  const positionFilter = position === "FLEX" ? undefined : position;
  const teamsParam = todayTeams && todayTeams.length > 0 ? todayTeams.join(",") : undefined;

  const { data: players = [], isLoading } = useQuery({
    queryKey: getGetPlayersQueryKey({ position: positionFilter, teams: teamsParam }),
    queryFn: () => getPlayers({ position: positionFilter, teams: teamsParam }),
    enabled: visible,
  });

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return players;
    return players.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.team.toLowerCase().includes(q)
    );
  }, [players, search]);

  const handleClose = () => {
    setSearch("");
    onClose();
  };

  const renderPlayer = ({ item }: { item: Player }) => {
    const alreadyPicked = selectedPlayerIds.includes(item.id);
    const teamColor = TEAM_COLORS[item.team] ?? Colors.primary;
    return (
      <TouchableOpacity
        style={[
          styles.playerRow,
          { borderColor: colors.border },
          alreadyPicked && { opacity: 0.4 },
        ]}
        onPress={() => {
          if (!alreadyPicked) {
            onSelect(item);
            handleClose();
          }
        }}
        disabled={alreadyPicked}
        activeOpacity={0.7}
      >
        <View style={[styles.teamBadge, { backgroundColor: teamColor }]}>
          <Text style={styles.teamBadgeText}>{item.team}</Text>
        </View>
        <View style={styles.playerInfo}>
          <Text style={[styles.playerName, { color: colors.text }]}>{item.name}</Text>
          <Text style={[styles.playerMeta, { color: colors.textSecondary }]}>
            {item.position} · {item.team}
          </Text>
        </View>
        <View style={styles.rowActions}>
          <TouchableOpacity
            onPress={(e) => {
              e.stopPropagation();
              setProfilePlayer(item);
            }}
            hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
            style={styles.infoButton}
          >
            <Feather name="info" size={18} color={colors.textSecondary} />
          </TouchableOpacity>
          {alreadyPicked ? (
            <Text style={[styles.alreadyPicked, { color: colors.textSecondary }]}>Picked</Text>
          ) : (
            <Feather name="plus-circle" size={22} color={Colors.primary} />
          )}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <>
      <Modal
        visible={visible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={handleClose}
      >
        <View style={[styles.container, { backgroundColor: colors.background }]}>
          <View style={[styles.header, { paddingTop: insets.top + 16, borderBottomColor: colors.border }]}>
            <View style={styles.headerContent}>
              <Text style={[styles.title, { color: colors.text }]}>
                Pick a {POSITION_LABELS[position]}
              </Text>
              <TouchableOpacity onPress={handleClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Feather name="x" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <View style={[styles.searchWrap, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name="search" size={16} color={colors.textSecondary} />
              <TextInput
                style={[styles.searchInput, { color: colors.text }]}
                placeholder="Search players or teams…"
                placeholderTextColor={colors.textSecondary}
                value={search}
                onChangeText={setSearch}
                autoCorrect={false}
                autoCapitalize="none"
                clearButtonMode="while-editing"
              />
            </View>
          </View>

          {isLoading ? (
            <View style={styles.loadingWrap}>
              <ActivityIndicator size="large" color={Colors.primary} />
            </View>
          ) : (
            <FlatList
              data={filtered}
              keyExtractor={(item) => String(item.id)}
              renderItem={renderPlayer}
              contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
              ItemSeparatorComponent={() => <View style={[styles.separator, { backgroundColor: colors.border }]} />}
              ListEmptyComponent={
                <View style={styles.emptyWrap}>
                  <Feather name={search ? "search" : "calendar"} size={32} color={colors.textSecondary} />
                  <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                    {search
                      ? `No players found for "${search}"`
                      : "No eligible players for today's games"}
                  </Text>
                </View>
              }
            />
          )}
        </View>
      </Modal>

      {profilePlayer && (
        <PlayerProfileCard
          visible={!!profilePlayer}
          playerId={profilePlayer.id}
          playerName={profilePlayer.name}
          playerTeam={profilePlayer.team}
          playerPosition={profilePlayer.position}
          onClose={() => setProfilePlayer(null)}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  headerContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    fontSize: 20,
    fontFamily: "PlusJakartaSans_700Bold",
  },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
  playerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  teamBadge: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  teamBadgeText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
  },
  playerInfo: { flex: 1 },
  playerName: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  playerMeta: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  alreadyPicked: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  rowActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  infoButton: {
    padding: 2,
  },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 78 },
  loadingWrap: { flex: 1, alignItems: "center", justifyContent: "center" },
  emptyWrap: { alignItems: "center", gap: 10, paddingTop: 60 },
  emptyText: { fontSize: 14, fontFamily: "Inter_400Regular" },
});
