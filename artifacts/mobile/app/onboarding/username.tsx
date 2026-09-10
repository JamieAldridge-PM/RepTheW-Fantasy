import { Feather } from "@expo/vector-icons";
import { ApiError, useUpdateUsername } from "@workspace/api-client-react";
import { router } from "expo-router";
import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useUser } from "@/contexts/UserContext";
import {
  isValidUsername,
  normalizeUsername,
  USERNAME_ERROR,
} from "@/lib/username";

export default function UsernameScreen() {
  const insets = useSafeAreaInsets();
  const { updateUsername } = useUser();
  const { mutate: patchUsername, isPending } = useUpdateUsername();
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleChange = (value: string) => {
    setUsername(normalizeUsername(value));
    setError(null);
  };

  const handleContinue = () => {
    const normalized = username.trim().toLowerCase();
    if (!isValidUsername(normalized)) {
      setError(USERNAME_ERROR);
      return;
    }

    patchUsername(
      { data: { username: normalized } },
      {
        onSuccess: (updated) => {
          updateUsername(updated.username);
          router.replace("/onboarding/team" as never);
        },
        onError: (requestError) => {
          if (requestError instanceof ApiError && requestError.status === 409) {
            setError("That username is already taken.");
          } else {
            setError("Could not save your username. Please try again.");
          }
        },
      }
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <View
        style={[
          styles.container,
          { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 24 },
        ]}
      >
        <View style={styles.icon}>
          <Feather name="at-sign" size={26} color="#FF4D6D" />
        </View>
        <Text style={styles.title}>Choose your username</Text>
        <Text style={styles.subtitle}>
          This is how other fans will see you in leagues and leaderboards.
        </Text>

        <View style={[styles.inputWrap, error ? styles.inputWrapError : null]}>
          <Text style={styles.atSign}>@</Text>
          <TextInput
            accessibilityLabel="Username"
            style={styles.input}
            value={username}
            onChangeText={handleChange}
            placeholder="your_username"
            placeholderTextColor="rgba(255,248,245,0.28)"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            maxLength={20}
            returnKeyType="next"
            onSubmitEditing={handleContinue}
          />
          <Text style={styles.count}>{username.length}/20</Text>
        </View>

        {error ? (
          <Text style={styles.errorText}>{error}</Text>
        ) : (
          <Text style={styles.hint}>
            Use lowercase letters, numbers, and underscores.
          </Text>
        )}

        <TouchableOpacity
          accessibilityLabel="Continue with username"
          style={[
            styles.button,
            (!isValidUsername(username) || isPending) && styles.buttonDisabled,
          ]}
          onPress={handleContinue}
          disabled={!isValidUsername(username) || isPending}
          activeOpacity={0.85}
        >
          {isPending ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <Text style={styles.buttonText}>Continue</Text>
              <Feather name="arrow-right" size={18} color="#FFFFFF" />
            </>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: "#18163D" },
  container: {
    flex: 1,
    paddingHorizontal: 24,
  },
  icon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,77,109,0.14)",
    marginBottom: 24,
  },
  title: {
    color: "#FFF8F5",
    fontSize: 28,
    fontFamily: "PlusJakartaSans_700Bold",
    letterSpacing: -0.5,
  },
  subtitle: {
    color: "rgba(255,248,245,0.55)",
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    lineHeight: 22,
    marginTop: 8,
    marginBottom: 28,
  },
  inputWrap: {
    height: 58,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.15)",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
  },
  inputWrapError: {
    borderColor: "#FF4D6D",
    backgroundColor: "rgba(255,77,109,0.08)",
  },
  atSign: {
    color: "rgba(255,248,245,0.45)",
    fontSize: 17,
    fontFamily: "Inter_600SemiBold",
    marginRight: 4,
  },
  input: {
    flex: 1,
    color: "#FFF8F5",
    fontSize: 17,
    fontFamily: "Inter_600SemiBold",
    paddingVertical: 0,
  },
  count: {
    color: "rgba(255,248,245,0.35)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    marginLeft: 8,
  },
  hint: {
    color: "rgba(255,248,245,0.4)",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 10,
  },
  errorText: {
    color: "#FF4D6D",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: 10,
  },
  button: {
    height: 54,
    borderRadius: 14,
    backgroundColor: "#FF4D6D",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 28,
  },
  buttonDisabled: { opacity: 0.4 },
  buttonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "PlusJakartaSans_700Bold",
  },
});