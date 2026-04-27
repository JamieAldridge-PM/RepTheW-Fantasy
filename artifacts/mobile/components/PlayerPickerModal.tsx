import { Feather } from "@expo/vector-icons";
import { getGetPlayersQueryKey, getPlayers } from "@workspace/api-client-react";
import type { Player } from "@workspace/api-client-react";
import { useQuery } from "@tanstack/react-query";
import React, { useEffect, useMemo, useState } from "react";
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
import { type SlotType, SLOT_LABEL, SLOT_COLOR, SLOT_TIER_LABEL } from "@/types/slots";

interface PlayerPickerModalProps {
  visible: boolean;
  slotType: SlotType;
  selectedPlayerIds: number[];
  todayTeams?: string[];
  onSelect: (player: Player) => void;
  onClose: () => void;
}

const TIER_NAMES: Record<number, string> = {
  1: "Elite",
  2: "Star",
  3: "Starter",
  4: "Value",
};

const TIER_COLORS: Record<number, string> = {
  1: "#DC2626",
  2: "#EA580C",
  3: "#2563EB",
  4: "#6B7280",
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

function isEligibleForSlot(player: Player, slotType: SlotType): boolean {
  const tier = player.tier ?? 4;
  if (slotType === "guard") {
    return player.position === "G" && (tier === 1 || tier === 2);
  }
  if (slotType === "post") {
    return (player.position === "F" || player.position === "C") && (tier === 1 || tier === 2);
  }
  // flex
  return tier === 3 || tier === 4;
}

export default function PlayerPickerModal({
  visible,
  slotType,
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

  // Reset search and profile when the active slot changes (auto-advance)
  useEffect(() => {
    setSearch("");
    setProfilePlayer(null);
  }, [slotType]);

  const todayTeamsSet = useMemo(
    () => new Set(todayTeams ?? []),
    [todayTeams]
  );

  const { data: players = [], isLoading } = useQuery({
    queryKey: getGetPlayersQueryKey(),
    queryFn: () => getPlayers(),
    enabled: visible,
  });

  const { eligible, ineligible } = useMemo(() => {
    const q = search.toLowerCase().trim();
    const filtered = q
      ? players.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.team.toLowerCase().includes(q)
        )
      : players;

    const elig: Player[] = [];
    const inelig: Player[] = [];
    for (const p of filtered) {
      if (isEligibleForSlot(p, slotType)) {
        elig.push(p);
      } else {
        inelig.push(p);
      }
    }
    return { eligible: elig, ineligible: inelig };
  }, [players, search, slotType]);

  const sortedPlayers = useMemo(() => {
    const posOrder = ["G", "F", "C"];
    const sortFn = (a: Player, b: Player) =>
      posOrder.indexOf(a.position) - posOrder.indexOf(b.position);
    // Order: eligible+playing, eligible+no-game, ineligible
    const eligPlaying = eligible.filter((p) => todayTeamsSet.size === 0 || todayTeamsSet.has(p.team));
    const eligNoGame = eligible.filter((p) => todayTeamsSet.size > 0 && !todayTeamsSet.has(p.team));
    return [
      ...eligPlaying.sort(sortFn),
      ...eligNoGame.sort(sortFn),
      ...ineligible.sort(sortFn),
    ];
  }, [eligible, ineligible, todayTeamsSet]);

  const handleClose = () => {
    setSearch("");
    onClose();
  };

  const slotColor = SLOT_COLOR[slotType];

  const renderPlayer = ({ item }: { item: Player }) => {
    const alreadyPicked = selectedPlayerIds.includes(item.id);
    const eligibleForSlot = isEligibleForSlot(item, slotType);
    const hasGameToday = todayTeamsSet.size === 0 || todayTeamsSet.has(item.team);
    const disabled = alreadyPicked || !eligibleForSlot || !hasGameToday;
    const teamColor = TEAM_COLORS[item.team] ?? Colors.primary;
    const tier = item.tier ?? 4;
    const tierName = TIER_NAMES[tier] ?? "Value";
    const tierColor = TIER_COLORS[tier] ?? "#6B7280";

    let statusEl: React.ReactNode;
    if (alreadyPicked) {
      statusEl = <Text style={[styles.alreadyPicked, { color: colors.textSecondary }]}>Picked</Text>;
    } else if (!hasGameToday) {
      statusEl = <Text style={[styles.alreadyPicked, { color: colors.textSecondary }]}>No game</Text>;
    } else if (!eligibleForSlot) {
      statusEl = <Feather name="slash" size={18} color={colors.textSecondary} />;
    } else {
      statusEl = <Feather name="plus-circle" size={22} color={Colors.primary} />;
    }

    return (
      <TouchableOpacity
        style={[
          styles.playerRow,
          { borderColor: colors.border },
          disabled && { opacity: 0.35 },
        ]}
        onPress={() => {
          if (!disabled) {
            onSelect(item);
          }
        }}
        disabled={disabled}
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
        <View style={styles.rowRight}>
          <View style={[styles.tierBadge, { backgroundColor: tierColor + "20", borderColor: tierColor }]}>
            <Text style={[styles.tierBadgeText, { color: tierColor }]}>T{tier} {tierName}</Text>
          </View>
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
          {statusEl}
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
              <View style={styles.headerLeft}>
                <View style={[styles.slotDot, { backgroundColor: slotColor }]} />
                <Text style={[styles.title, { color: colors.text }]}>
                  Pick a {SLOT_LABEL[slotType]}
                </Text>
              </View>
              <TouchableOpacity onPress={handleClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Feather name="x" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <View style={[styles.tierRuleBar, { backgroundColor: slotColor + "18", borderColor: slotColor + "40" }]}>
              <Feather name="shield" size={13} color={slotColor} />
              <Text style={[styles.tierRuleText, { color: slotColor }]}>
                {SLOT_TIER_LABEL[slotType]}
              </Text>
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
              data={sortedPlayers}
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
    gap: 10,
  },
  headerContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  slotDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  title: {
    fontSize: 20,
    fontFamily: "PlusJakartaSans_700Bold",
  },
  tierRuleBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  tierRuleText: {
    fontSize: 12,
    fontFamily: "Inter_600SemiBold",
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
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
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
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
  },
  playerMeta: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  rowRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  tierBadge: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  tierBadgeText: {
    fontSize: 10,
    fontFamily: "Inter_700Bold",
  },
  alreadyPicked: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
  },
  infoButton: {
    padding: 2,
  },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 76 },
  loadingWrap: { flex: 1, alignItems: "center", justifyContent: "center" },
  emptyWrap: { alignItems: "center", gap: 10, paddingTop: 60 },
  emptyText: { fontSize: 14, fontFamily: "Inter_400Regular" },
});
