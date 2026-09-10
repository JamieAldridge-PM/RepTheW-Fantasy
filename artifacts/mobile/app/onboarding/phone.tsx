import { Feather } from "@expo/vector-icons";
import { sendOtp, verifyOtp } from "@workspace/api-client-react";
import { router } from "expo-router";
import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useUser } from "@/contexts/UserContext";

interface Country {
  flag: string;
  name: string;
  code: string;
}

const COUNTRIES: Country[] = [
  { flag: "🇺🇸", name: "United States", code: "+1" },
  { flag: "🇨🇦", name: "Canada", code: "+1" },
  { flag: "🇬🇧", name: "United Kingdom", code: "+44" },
  { flag: "🇦🇺", name: "Australia", code: "+61" },
  { flag: "🇳🇿", name: "New Zealand", code: "+64" },
  { flag: "🇮🇪", name: "Ireland", code: "+353" },
  { flag: "🇩🇪", name: "Germany", code: "+49" },
  { flag: "🇫🇷", name: "France", code: "+33" },
  { flag: "🇪🇸", name: "Spain", code: "+34" },
  { flag: "🇮🇹", name: "Italy", code: "+39" },
  { flag: "🇳🇱", name: "Netherlands", code: "+31" },
  { flag: "🇧🇪", name: "Belgium", code: "+32" },
  { flag: "🇸🇪", name: "Sweden", code: "+46" },
  { flag: "🇳🇴", name: "Norway", code: "+47" },
  { flag: "🇩🇰", name: "Denmark", code: "+45" },
  { flag: "🇵🇱", name: "Poland", code: "+48" },
  { flag: "🇧🇷", name: "Brazil", code: "+55" },
  { flag: "🇲🇽", name: "Mexico", code: "+52" },
  { flag: "🇯🇵", name: "Japan", code: "+81" },
  { flag: "🇰🇷", name: "South Korea", code: "+82" },
  { flag: "🇨🇳", name: "China", code: "+86" },
  { flag: "🇮🇳", name: "India", code: "+91" },
  { flag: "🇿🇦", name: "South Africa", code: "+27" },
  { flag: "🇳🇬", name: "Nigeria", code: "+234" },
  { flag: "🇵🇭", name: "Philippines", code: "+63" },
];

const DEV_USERS = [
  { label: "H2H_UserAlpha", phone: "+15550100001" },
  { label: "H2H_UserBeta",  phone: "+15550100002" },
  { label: "H2H_UserGamma", phone: "+15550100003" },
];

export default function PhoneScreen() {
  const insets = useSafeAreaInsets();
  const inputRef = useRef<TextInput>(null);
  const { loginWithToken } = useUser();

  const [country, setCountry] = useState<Country>(COUNTRIES[0]);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [number, setNumber] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quickLoginLoading, setQuickLoginLoading] = useState<string | null>(null);

  const handleQuickLogin = async (phone: string, label: string) => {
    setError(null);
    setQuickLoginLoading(label);
    try {
      await sendOtp({ phone });
      const result = await verifyOtp({ phone, code: "000000" });
      await loginWithToken(result.token, result.user, result.needsUsername);
      if (result.needsUsername) {
        router.replace("/onboarding/username" as never);
      } else if (result.user.favoriteTeam) {
        router.replace("/(tabs)");
      } else {
        router.replace("/onboarding/team" as never);
      }
    } catch {
      setError(`Quick login failed for ${label}. Is the seed data loaded?`);
    } finally {
      setQuickLoginLoading(null);
    }
  };

  const fullPhone = `${country.code}${number.replace(/\D/g, "")}`;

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
      router.push(
        `/onboarding/otp?phone=${encodeURIComponent(fullPhone)}` as never
      );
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
    <>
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
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
          >
            <Feather name="arrow-left" size={22} color="rgba(255,248,245,0.8)" />
          </TouchableOpacity>

          <View style={styles.content}>
            <Text style={styles.title}>What's your number?</Text>
            <Text style={styles.subtitle}>
              We'll send a 6-digit code to verify it's you.
            </Text>

            <View style={[styles.inputRow, error ? styles.inputRowError : null]}>
              <TouchableOpacity
                style={styles.countryButton}
                onPress={() => setPickerVisible(true)}
                activeOpacity={0.7}
              >
                <Text style={styles.flag}>{country.flag}</Text>
                <Text style={styles.countryCodeText}>{country.code}</Text>
                <Feather
                  name="chevron-down"
                  size={14}
                  color="rgba(255,248,245,0.5)"
                />
              </TouchableOpacity>
              <View style={styles.divider} />
              <TextInput
                ref={inputRef}
                style={styles.input}
                placeholder="(555) 000-0000"
                placeholderTextColor="rgba(255,248,245,0.3)"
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

            <Text style={styles.disclaimer}>Standard SMS rates may apply.</Text>
          </View>

          {__DEV__ && (
            <View style={styles.devBanner}>
              <Text style={styles.devBannerLabel}>DEV · Quick Login</Text>
              <View style={styles.devButtonRow}>
                {DEV_USERS.map(({ label, phone }) => (
                  <TouchableOpacity
                    key={label}
                    style={[
                      styles.devButton,
                      quickLoginLoading === label && styles.devButtonLoading,
                    ]}
                    onPress={() => handleQuickLogin(phone, label)}
                    disabled={quickLoginLoading !== null}
                    activeOpacity={0.75}
                  >
                    {quickLoginLoading === label ? (
                      <ActivityIndicator size="small" color="#18163D" />
                    ) : (
                      <Text style={styles.devButtonText}>{label}</Text>
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>

      <Modal
        visible={pickerVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setPickerVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setPickerVisible(false)}
        >
          <View
            style={[styles.pickerSheet, { paddingBottom: insets.bottom + 16 }]}
          >
            <View style={styles.pickerHandle} />
            <Text style={styles.pickerTitle}>Select Country</Text>
            <FlatList
              data={COUNTRIES}
              keyExtractor={(item) => item.name}
              showsVerticalScrollIndicator={false}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[
                    styles.countryRow,
                    item.name === country.name && styles.countryRowSelected,
                  ]}
                  onPress={() => {
                    setCountry(item);
                    setPickerVisible(false);
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={styles.rowFlag}>{item.flag}</Text>
                  <Text style={styles.rowName}>{item.name}</Text>
                  <Text style={styles.rowCode}>{item.code}</Text>
                  {item.name === country.name && (
                    <Feather name="check" size={16} color="#FF4D6D" />
                  )}
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </>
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
    borderColor: "#FF4D6D",
  },
  countryButton: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 6,
    height: "100%",
  },
  flag: {
    fontSize: 20,
  },
  countryCodeText: {
    color: "#FFF8F5",
    fontSize: 15,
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
    color: "#FFF8F5",
    fontSize: 17,
    fontFamily: "Inter_400Regular",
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
    fontFamily: "PlusJakartaSans_700Bold",
  },
  disclaimer: {
    color: "rgba(255,248,245,0.3)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
  },
  devBanner: {
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.1)",
    paddingTop: 16,
    gap: 10,
  },
  devBannerLabel: {
    color: "rgba(255,200,80,0.8)",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    textAlign: "center",
    letterSpacing: 1,
  },
  devButtonRow: {
    flexDirection: "row",
    gap: 8,
  },
  devButton: {
    flex: 1,
    backgroundColor: "rgba(255,200,80,0.15)",
    borderWidth: 1,
    borderColor: "rgba(255,200,80,0.4)",
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  devButtonLoading: {
    opacity: 0.6,
  },
  devButtonText: {
    color: "rgba(255,200,80,0.9)",
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "flex-end",
  },
  pickerSheet: {
    backgroundColor: "#241F50",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 12,
    paddingHorizontal: 16,
    maxHeight: "70%",
  },
  pickerHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignSelf: "center",
    marginBottom: 16,
  },
  pickerTitle: {
    color: "#FFF8F5",
    fontSize: 17,
    fontFamily: "PlusJakartaSans_700Bold",
    textAlign: "center",
    marginBottom: 12,
  },
  countryRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 13,
    paddingHorizontal: 8,
    borderRadius: 10,
    gap: 12,
  },
  countryRowSelected: {
    backgroundColor: "rgba(255,77,109,0.12)",
  },
  rowFlag: {
    fontSize: 22,
    width: 30,
    textAlign: "center",
  },
  rowName: {
    flex: 1,
    color: "#FFF8F5",
    fontSize: 15,
    fontFamily: "Inter_400Regular",
  },
  rowCode: {
    color: "rgba(255,248,245,0.5)",
    fontSize: 14,
    fontFamily: "Inter_400Regular",
  },
});
