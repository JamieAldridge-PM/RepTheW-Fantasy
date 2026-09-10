import { Feather } from "@expo/vector-icons";
import { verifyOtp } from "@workspace/api-client-react";
import { router, useLocalSearchParams } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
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

export default function OtpScreen() {
  const insets = useSafeAreaInsets();
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const { loginWithToken } = useUser();

  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<TextInput>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 300);
    return () => clearTimeout(timer);
  }, []);

  const handleChange = (text: string) => {
    const cleaned = text.replace(/\D/g, "").slice(0, 6);
    setCode(cleaned);
    setError(null);
    if (cleaned.length === 6) {
      handleVerify(cleaned);
    }
  };

  const handleVerify = async (finalCode?: string) => {
    const codeToVerify = finalCode ?? code;
    if (codeToVerify.length < 6) {
      setError("Enter the full 6-digit code");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const result = await verifyOtp({ phone: phone ?? "", code: codeToVerify });
      await loginWithToken(result.token, result.user, result.needsUsername);
      if (result.needsUsername) {
        router.replace("/onboarding/username" as never);
      } else if (result.user.favoriteTeam) {
        router.replace("/(tabs)");
      } else {
        router.replace("/onboarding/team" as never);
      }
    } catch {
      setError("Incorrect code. Please try again.");
      setCode("");
      setTimeout(() => inputRef.current?.focus(), 50);
    } finally {
      setLoading(false);
    }
  };

  const maskedPhone = phone
    ? `(•••) •••-${phone.slice(-4)}`
    : "your number";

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
          <Feather name="arrow-left" size={22} color="rgba(255,248,245,0.8)" />
        </TouchableOpacity>

        <View style={styles.content}>
          <Text style={styles.title}>Check your texts</Text>
          <Text style={styles.subtitle}>
            We sent a 6-digit code to {maskedPhone}
          </Text>

          <TextInput
            ref={inputRef}
            style={[styles.codeInput, error ? styles.codeInputError : code.length > 0 ? styles.codeInputFilled : null]}
            value={code}
            onChangeText={handleChange}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="000000"
            placeholderTextColor="rgba(255,248,245,0.25)"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
          />

          {error && <Text style={styles.errorText}>{error}</Text>}

          <TouchableOpacity
            style={[styles.button, (loading || code.length < 6) && styles.buttonDisabled]}
            onPress={() => handleVerify()}
            disabled={loading || code.length < 6}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.buttonText}>Verify Code</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.resendButton}
            onPress={() => router.back()}
            activeOpacity={0.7}
          >
            <Text style={styles.resendText}>Didn't get it? Go back and resend</Text>
          </TouchableOpacity>
        </View>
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
    marginBottom: 8,
  },
  codeInput: {
    height: 64,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.15)",
    paddingHorizontal: 20,
    color: "#FFF8F5",
    fontSize: 28,
    fontFamily: "Inter_700Bold",
    letterSpacing: 8,
  },
  codeInputFilled: {
    borderColor: "#FF4D6D",
    backgroundColor: "rgba(255,77,109,0.12)",
  },
  codeInputError: {
    borderColor: "#FF4D6D",
    backgroundColor: "rgba(255,77,109,0.08)",
  },
  errorText: {
    color: "#FF4D6D",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    marginTop: -4,
  },
  button: {
    backgroundColor: "#FF4D6D",
    borderRadius: 14,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  buttonDisabled: { opacity: 0.4 },
  buttonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "PlusJakartaSans_700Bold",
  },
  resendButton: {
    alignItems: "center",
    paddingVertical: 8,
  },
  resendText: {
    color: "rgba(255,248,245,0.45)",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textDecorationLine: "underline",
  },
});
