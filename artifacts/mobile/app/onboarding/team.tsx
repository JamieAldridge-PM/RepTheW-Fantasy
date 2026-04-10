import { Feather } from "@expo/vector-icons";
import { setFavoriteTeam } from "@workspace/api-client-react";
import { router } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useUser } from "@/contexts/UserContext";

const WNBA_TEAMS = [
  { abbr: "ATL", name: "Atlanta Dream",       color: "#C8102E" },
  { abbr: "CHI", name: "Chicago Sky",          color: "#418FDE" },
  { abbr: "CON", name: "Connecticut Sun",      color: "#F05023" },
  { abbr: "DAL", name: "Dallas Wings",         color: "#0C2340" },
  { abbr: "IND", name: "Indiana Fever",        color: "#002D62" },
  { abbr: "LV",  name: "Las Vegas Aces",       color: "#5A1E7E" },
  { abbr: "LA",  name: "Los Angeles Sparks",   color: "#552583" },
  { abbr: "MIN", name: "Minnesota Lynx",       color: "#266092" },
  { abbr: "NY",  name: "New York Liberty",     color: "#20385B" },
  { abbr: "PHX", name: "Phoenix Mercury",      color: "#CB6015" },
  { abbr: "SEA", name: "Seattle Storm",        color: "#2C5234" },
  { abbr: "WAS", name: "Washington Mystics",   color: "#002B5C" },
];

export default function TeamSelectionScreen() {
  const insets = useSafeAreaInsets();
  const { user, updateFavoriteTeam } = useUser();
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.favoriteTeam) {
      router.replace("/(tabs)");
    }
  }, [user?.favoriteTeam]);

  const handleConfirm = async () => {
    if (!selected) return;
    setLoading(true);
    setError(null);
    try {
      await setFavoriteTeam({ favoriteTeam: selected });
      updateFavoriteTeam(selected);
      router.replace("/(tabs)");
    } catch {
      setError("Couldn't save your team. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text style={styles.title}>Pick your squad</Text>
        <Text style={styles.subtitle}>
          We'll personalise your Full Court experience around your team
        </Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {WNBA_TEAMS.map((team) => {
          const isSelected = selected === team.name;
          return (
            <TouchableOpacity
              key={team.abbr}
              style={[
                styles.teamRow,
                isSelected && styles.teamRowSelected,
              ]}
              onPress={() => setSelected(team.name)}
              activeOpacity={0.75}
            >
              <View style={[styles.badge, { backgroundColor: team.color }]}>
                <Text style={styles.badgeText}>{team.abbr}</Text>
              </View>
              <Text style={[styles.teamName, isSelected && styles.teamNameSelected]}>
                {team.name}
              </Text>
              {isSelected && (
                <Feather name="check-circle" size={20} color="#FF4D6D" style={styles.checkIcon} />
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {error && (
        <Text style={styles.errorText}>{error}</Text>
      )}

      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <TouchableOpacity
          style={[styles.ctaButton, (!selected || loading) && styles.ctaDisabled]}
          onPress={handleConfirm}
          disabled={!selected || loading}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <Text style={styles.ctaText}>Let's Go!</Text>
              <Feather name="arrow-right" size={18} color="#FFFFFF" />
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#18163D",
  },
  header: {
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 16,
    gap: 6,
  },
  title: {
    color: "#FFF8F5",
    fontSize: 28,
    fontFamily: "PlusJakartaSans_700Bold",
    letterSpacing: -0.5,
  },
  subtitle: {
    color: "rgba(255,248,245,0.55)",
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    lineHeight: 20,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 8,
  },
  teamRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.06)",
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderWidth: 1.5,
    borderColor: "transparent",
    gap: 14,
  },
  teamRowSelected: {
    backgroundColor: "rgba(255,77,109,0.12)",
    borderColor: "#FF4D6D",
  },
  badge: {
    width: 48,
    height: 28,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
  },
  teamName: {
    flex: 1,
    color: "rgba(255,248,245,0.8)",
    fontSize: 15,
    fontFamily: "Inter_500Medium",
  },
  teamNameSelected: {
    color: "#FFF8F5",
  },
  checkIcon: {
    marginLeft: "auto",
  },
  errorText: {
    color: "#FF4D6D",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    marginHorizontal: 24,
    marginBottom: 8,
  },
  footer: {
    paddingHorizontal: 24,
    paddingTop: 8,
  },
  ctaButton: {
    backgroundColor: "#FF4D6D",
    borderRadius: 14,
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  ctaDisabled: {
    opacity: 0.4,
  },
  ctaText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "PlusJakartaSans_700Bold",
  },
});
