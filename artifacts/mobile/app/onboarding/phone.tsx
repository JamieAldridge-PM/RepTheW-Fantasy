import { Feather } from "@expo/vector-icons";
import { sendOtp } from "@workspace/api-client-react";
import { router, type Href } from "expo-router";
import React, { useRef, useState } from "react";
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

export default function PhoneScreen() {
  const insets = useSafeAreaInsets();
  const inputRef = useRef<TextInput>(null);

  const [countryCode] = useState("+1");
  const [number, setNumber] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fullPhone = `${countryCode}${number.replace(/\D/g, "")}`;

  const handleSend = async () => {
    const digits = number.replace(/\D/g, "");
    if (digits.length < 7) {
      setError("Enter a valid phone number");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await sendOtp({ phone: fullPhone });
      router.push({
        pathname: "/onboarding/otp" as Href,
        params: { phone: fullPhone },
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Couldn't send code. Try again.";
      if (message.includes("not configured")) {
        setError("Phone sign-in is not available yet.");
      } else {
        setError("Couldn't send code. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <View
        style={[
          styles.container,
          { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 },
        ]}
      >
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <Feather name="arrow-left" size={22} color="rgba(255,255,255,0.8)" />
        </TouchableOpacity>

        <View style={styles.content}>
          <Text style={styles.title}>What's your number?</Text>
          <Text style={styles.subtitle}>
            We'll send a 6-digit code to verify it's you.
          </Text>

          <View style={[styles.inputRow, error ? styles.inputRowError : null]}>
            <View style={styles.countryCode}>
              <Text style={styles.countryCodeText}>{countryCode}</Text>
            </View>
            <View style={styles.divider} />
            <TextInput
              ref={inputRef}
              style={styles.input}
              placeholder="(555) 000-0000"
              placeholderTextColor="rgba(255,255,255,0.3)"
              value={number}
              onChangeText={(t) => {
                setNumber(t);
                setError(null);
              }}
              keyboardType="phone-pad"
              autoFocus
              maxLength={14}
              returnKeyType="send"
              onSubmitEditing={handleSend}
            />
          </View>

          {error && <Text style={styles.errorText}>{error}</Text>}

          <TouchableOpacity
            style={[styles.button, loading && styles.buttonDisabled]}
            onPress={handleSend}
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Text style={styles.buttonText}>Send Code</Text>
                <Feather name="arrow-right" size={18} color="#FFFFFF" />
              </>
            )}
          </TouchableOpacity>

          <Text style={styles.disclaimer}>
            Standard SMS rates may apply.
          </Text>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: "#1A2744" },
  container: {
    flex: 1,
    paddingHorizontal: 24,
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 32,
  },
  content: {
    flex: 1,
    gap: 16,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 28,
    fontFamily: "Inter_700Bold",
    letterSpacing: -0.5,
  },
  subtitle: {
    color: "rgba(255,255,255,0.55)",
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    lineHeight: 22,
    marginBottom: 8,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.15)",
    height: 54,
    overflow: "hidden",
  },
  inputRowError: {
    borderColor: "#EF4444",
  },
  countryCode: {
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  countryCodeText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  divider: {
    width: 1,
    height: 24,
    backgroundColor: "rgba(255,255,255,0.2)",
  },
  input: {
    flex: 1,
    paddingHorizontal: 14,
    color: "#FFFFFF",
    fontSize: 17,
    fontFamily: "Inter_400Regular",
  },
  errorText: {
    color: "#EF4444",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: -4,
  },
  button: {
    backgroundColor: "#FF6B35",
    borderRadius: 14,
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 8,
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_700Bold",
  },
  disclaimer: {
    color: "rgba(255,255,255,0.3)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
});
