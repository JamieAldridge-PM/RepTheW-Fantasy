import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
  useColorScheme,
} from "react-native";
import { useLocalSearchParams, router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import Colors from "@/constants/colors";
import { useUser } from "@/contexts/UserContext";
import { useJoinLeague } from "@workspace/api-client-react";

type JoinStatus = "waiting_for_user" | "joining" | "success" | "error";

export default function JoinLeagueScreen() {
  const { inviteCode } = useLocalSearchParams<{ inviteCode: string }>();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const colors = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();
  const { user, isLoading: userLoading } = useUser();
  const joinLeagueMutation = useJoinLeague();
  const [status, setStatus] = useState<JoinStatus>("waiting_for_user");
  const [errorMsg, setErrorMsg] = useState("");
  const [leagueName, setLeagueName] = useState("");

  useEffect(() => {
    if (userLoading) return;
    if (!user) {
      setStatus("waiting_for_user");
      return;
    }
    if (!inviteCode || status !== "waiting_for_user") return;
    handleJoin();
  }, [user, userLoading, inviteCode]);

  const handleJoin = async () => {
    if (!user || !inviteCode) return;
    setStatus("joining");
    try {
      const result = await joinLeagueMutation.mutateAsync({
        inviteCode: inviteCode.toLowerCase(),
        data: { userId: user.userId },
      });
      setLeagueName(result.name ?? "");
      setStatus("success");
    } catch (err: unknown) {
      const anyErr = err as { response?: { status?: number } };
      if (anyErr?.response?.status === 404) {
        setErrorMsg("Invite code not found. It may have expired or been mistyped.");
      } else {
        setErrorMsg("Something went wrong. Please try again.");
      }
      setStatus("error");
    }
  };

  const goToLeaderboard = () => {
    router.replace("/(tabs)/leaderboard");
  };

  const goHome = () => {
    router.replace("/(tabs)");
  };

  const renderContent = () => {
    if (userLoading || status === "joining") {
      return (
        <>
          <ActivityIndicator size="large" color={Colors.primary} style={styles.loader} />
          <Text style={[styles.title, { color: colors.text }]}>
            {userLoading ? "Loading…" : "Joining league…"}
          </Text>
          {!userLoading && (
            <Text style={[styles.sub, { color: colors.textSecondary }]}>
              Using invite code: {inviteCode}
            </Text>
          )}
        </>
      );
    }

    if (status === "waiting_for_user") {
      return (
        <>
          <Feather name="user" size={40} color={colors.textSecondary} style={styles.statusIcon} />
          <Text style={[styles.title, { color: colors.text }]}>Set up your profile first</Text>
          <Text style={[styles.sub, { color: colors.textSecondary }]}>
            You need to choose a fan name before joining a league. Tap below to get started — your invite link will still work after.
          </Text>
          <TouchableOpacity style={[styles.btn, { backgroundColor: Colors.primary }]} onPress={goHome}>
            <Text style={styles.btnText}>Get Started</Text>
          </TouchableOpacity>
        </>
      );
    }

    if (status === "success") {
      return (
        <>
          <Feather name="check-circle" size={40} color={Colors.primary} style={styles.statusIcon} />
          <Text style={[styles.title, { color: colors.text }]}>You're in!</Text>
          {leagueName ? (
            <Text style={[styles.sub, { color: colors.textSecondary }]}>
              You've joined{" "}
              <Text style={{ fontFamily: "Inter_700Bold", color: colors.text }}>{leagueName}</Text>
              . Start picking and compete with your league!
            </Text>
          ) : (
            <Text style={[styles.sub, { color: colors.textSecondary }]}>
              League joined successfully. Head to the Leaderboard to see your standings.
            </Text>
          )}
          <TouchableOpacity style={[styles.btn, { backgroundColor: Colors.primary }]} onPress={goToLeaderboard}>
            <Text style={styles.btnText}>View League</Text>
          </TouchableOpacity>
        </>
      );
    }

    return (
      <>
        <Feather name="alert-circle" size={40} color={Colors.primary} style={styles.statusIcon} />
        <Text style={[styles.title, { color: colors.text }]}>Couldn't join</Text>
        <Text style={[styles.sub, { color: colors.textSecondary }]}>{errorMsg}</Text>
        <TouchableOpacity
          style={[styles.btn, { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }]}
          onPress={goHome}
        >
          <Text style={[styles.btnText, { color: colors.text }]}>Go Home</Text>
        </TouchableOpacity>
      </>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background, paddingTop: insets.top + 24 }]}>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={[styles.iconCircle, { backgroundColor: Colors.secondary }]}>
          <Feather name="users" size={32} color="#FFFFFF" />
        </View>
        {renderContent()}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  card: {
    width: "100%",
    maxWidth: 400,
    borderRadius: 24,
    borderWidth: 1,
    padding: 32,
    alignItems: "center",
    gap: 12,
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  loader: {
    marginVertical: 8,
  },
  statusIcon: {
    marginVertical: 4,
  },
  title: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    textAlign: "center",
  },
  sub: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 20,
  },
  btn: {
    width: "100%",
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
    marginTop: 8,
  },
  btnText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: "#FFFFFF",
  },
});
