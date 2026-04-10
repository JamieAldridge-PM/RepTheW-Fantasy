import { Feather } from "@expo/vector-icons";
import { verifyOtp } from "@workspace/api-client-react";
import { router, useLocalSearchParams } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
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

const CODE_LENGTH = 6;

export default function OtpScreen() {
  const insets = useSafeAreaInsets();
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const { loginWithToken } = useUser();

  const [digits, setDigits] = useState<string[]>(Array(CODE_LENGTH).fill(""));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refs = useRef<Array<TextInput | null>>(Array(CODE_LENGTH).fill(null));

  useEffect(() => {
    const timer = setTimeout(() => {
      refs.current[0]?.focus();
    }, 300);
    return () => clearTimeout(timer);
  }, []);

  const focusNext = (index: number) => {
    if (index < CODE_LENGTH - 1) {
      refs.current[index + 1]?.focus();
    }
  };

  const focusPrev = (index: number) => {
    if (index > 0) {
      refs.current[index - 1]?.focus();
    }
  };

  const handleChange = useCallback(
    (text: string, index: number) => {
      const cleaned = text.replace(/\D/g, "");
      if (cleaned.length > 1) {
        const chars = cleaned.slice(0, CODE_LENGTH).split("");
        const newDigits = [...digits];
        chars.forEach((c, i) => {
          if (index + i < CODE_LENGTH) newDigits[index + i] = c;
        });
        setDigits(newDigits);
        setError(null);
        const nextFocus = Math.min(index + chars.length, CODE_LENGTH - 1);
        refs.current[nextFocus]?.focus();
        if (newDigits.every((d) => d !== "")) {
          handleVerify(newDigits.join(""));
        }
        return;
      }

      const newDigits = [...digits];
      newDigits[index] = cleaned;
      setDigits(newDigits);
      setError(null);

      if (cleaned) {
        focusNext(index);
        if (newDigits.every((d) => d !== "")) {
          handleVerify(newDigits.join(""));
        }
      }
    },
    [digits]
  );

  const handleKeyPress = useCallback(
    (key: string, index: number) => {
      if (key === "Backspace" && !digits[index]) {
        focusPrev(index);
      }
    },
    [digits]
  );

  const handleVerify = async (code?: string) => {
    const finalCode = code ?? digits.join("");
    if (finalCode.length < CODE_LENGTH) {
      setError("Enter the full 6-digit code");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const result = await verifyOtp({ phone: phone ?? "", code: finalCode });
      await loginWithToken(result.token, result.user);
      if (result.user.favoriteTeam) {
        router.replace("/(tabs)");
      } else {
        router.replace("/onboarding/team" as never);
      }
    } catch {
      setError("Incorrect code. Please try again.");
      setDigits(Array(CODE_LENGTH).fill(""));
      setTimeout(() => refs.current[0]?.focus(), 50);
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

        <View style={styles.codeRow}>
          {digits.map((digit, i) => (
            <TextInput
              key={i}
              ref={(el) => {
                refs.current[i] = el;
              }}
              style={[
                styles.codeBox,
                digit ? styles.codeBoxFilled : null,
                error ? styles.codeBoxError : null,
              ]}
              value={digit}
              onChangeText={(t) => handleChange(t, i)}
              onKeyPress={({ nativeEvent }) =>
                handleKeyPress(nativeEvent.key, i)
              }
              keyboardType="number-pad"
              maxLength={CODE_LENGTH}
              selectTextOnFocus
            />
          ))}
        </View>

        {error && <Text style={styles.errorText}>{error}</Text>}

        <TouchableOpacity
          style={[styles.button, loading && styles.buttonDisabled]}
          onPress={() => handleVerify()}
          disabled={loading}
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
  codeRow: {
    flexDirection: "row",
    gap: 10,
    justifyContent: "space-between",
    marginVertical: 8,
  },
  codeBox: {
    flex: 1,
    height: 56,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.15)",
    textAlign: "center",
    color: "#FFF8F5",
    fontSize: 22,
    fontFamily: "Inter_700Bold",
  },
  codeBoxFilled: {
    borderColor: "#FF4D6D",
    backgroundColor: "rgba(255,77,109,0.12)",
  },
  codeBoxError: {
    borderColor: "#FF4D6D",
    backgroundColor: "rgba(255,77,109,0.08)",
  },
  errorText: {
    color: "#FF4D6D",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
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
  buttonDisabled: { opacity: 0.6 },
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
