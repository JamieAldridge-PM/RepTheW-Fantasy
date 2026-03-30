import React from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  useColorScheme,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import Colors from "@/constants/colors";

export default function PicksScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const colors = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();

  const topPadding = Platform.OS === "web" ? 67 : insets.top;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingTop: topPadding + 16, paddingBottom: Platform.OS === "web" ? 34 : 100 }}
    >
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { color: colors.text }]}>My Picks</Text>
        <Text style={[styles.headerSub, { color: colors.textSecondary }]}>
          Build your lineup
        </Text>
      </View>

      <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Feather name="user-check" size={40} color={colors.textSecondary} />
        <Text style={[styles.emptyTitle, { color: colors.text }]}>No picks yet</Text>
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
          Select 5 players from today's slate to build your lineup. Lock in before tip-off!
        </Text>
      </View>

      <View style={[styles.positionSlots, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.slotsTitle, { color: colors.textSecondary }]}>LINEUP SLOTS</Text>
        {["G", "G", "F", "F", "C"].map((pos, i) => (
          <View key={i} style={[styles.slot, { borderColor: colors.border }]}>
            <View style={[styles.positionBadge, { backgroundColor: Colors.secondary }]}>
              <Text style={styles.positionText}>{pos}</Text>
            </View>
            <Text style={[styles.slotEmpty, { color: colors.textSecondary }]}>
              Pick a {pos === "G" ? "Guard" : pos === "F" ? "Forward" : "Center"}
            </Text>
            <Feather name="plus-circle" size={20} color={colors.textSecondary} />
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  headerTitle: {
    fontSize: 28,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.5,
  },
  headerSub: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    marginTop: 2,
  },
  emptyCard: {
    marginHorizontal: 20,
    borderRadius: 16,
    borderWidth: 1,
    padding: 32,
    alignItems: "center",
    gap: 12,
    marginBottom: 20,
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
  positionSlots: {
    marginHorizontal: 20,
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
  },
  slotsTitle: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 1,
    marginBottom: 12,
  },
  slot: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  positionBadge: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  positionText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontFamily: "Inter_700Bold",
  },
  slotEmpty: {
    flex: 1,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
});
