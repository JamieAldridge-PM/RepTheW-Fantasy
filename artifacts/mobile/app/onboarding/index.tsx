import { Feather } from "@expo/vector-icons";
import { authWithApple, authWithGoogle } from "@workspace/api-client-react";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Google from "expo-auth-session/providers/google";
import { router, type Href } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useUser } from "@/contexts/UserContext";
import SplashAnimation from "@/components/SplashAnimation";

WebBrowser.maybeCompleteAuthSession();

const GOOGLE_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID ?? "";
const googleEnabled = !!GOOGLE_CLIENT_ID;

export default function WelcomeScreen() {
  const insets = useSafeAreaInsets();
  const { loginWithToken } = useUser();
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSplash, setShowSplash] = useState(true);

  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    iosClientId: GOOGLE_CLIENT_ID || "placeholder",
    webClientId: GOOGLE_CLIENT_ID || "placeholder",
  });

  useEffect(() => {
    if (response?.type === "success") {
      const idToken = response.params.id_token;
      if (idToken) {
        handleGoogleToken(idToken);
      }
    } else if (response?.type === "error") {
      setGoogleLoading(false);
      setError("Google sign-in failed. Please try again.");
    } else if (response?.type === "dismiss") {
      setGoogleLoading(false);
    }
  }, [response]);

  const handleGoogleToken = async (idToken: string) => {
    try {
      const result = await authWithGoogle({ idToken });
      await loginWithToken(result.token, result.user);
      if (result.user.favoriteTeam) {
        router.replace("/(tabs)");
      } else {
        router.replace("/onboarding/team" as Href);
      }
    } catch {
      setError("Google sign-in failed. Please try again.");
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleGooglePress = async () => {
    if (!googleEnabled) return;
    setError(null);
    setGoogleLoading(true);
    try {
      await promptAsync();
    } catch {
      setGoogleLoading(false);
      setError("Google sign-in failed. Please try again.");
    }
  };

  const handleApplePress = async () => {
    setError(null);
    setAppleLoading(true);
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        ],
      });
      if (!credential.identityToken) throw new Error("No identity token");
      const displayName =
        credential.fullName?.givenName
          ? `${credential.fullName.givenName}${credential.fullName.familyName ?? ""}`
          : undefined;
      const result = await authWithApple({
        identityToken: credential.identityToken,
        username: displayName,
      });
      await loginWithToken(result.token, result.user);
      if (result.user.favoriteTeam) {
        router.replace("/(tabs)");
      } else {
        router.replace("/onboarding/team" as Href);
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.message !== "ERR_REQUEST_CANCELED") {
        setError("Apple sign-in failed. Please try again.");
      }
    } finally {
      setAppleLoading(false);
    }
  };

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 32 },
      ]}
    >
      {showSplash && (
        <SplashAnimation onComplete={() => setShowSplash(false)} />
      )}
      <View style={styles.hero}>
        <Image
          source={require("../../assets/images/repthew-icon.png")}
          style={styles.iconImage}
          resizeMode="cover"
        />
        <Text style={styles.appName}>
          <Text style={styles.appNameRep}>Rep </Text>
          <Text style={styles.appNameTheW}>TheW</Text>
        </Text>
        <Text style={styles.tagline}>
          Your crew. Your picks. Game day, every day.{"\n"}Join the group chat that runs the court.
        </Text>
      </View>

      <View style={styles.authSection}>
        {error && <Text style={styles.errorText}>{error}</Text>}

        <TouchableOpacity
          style={styles.authButton}
          onPress={() => {
            setError(null);
            router.push("/onboarding/phone" as Href);
          }}
          activeOpacity={0.85}
        >
          <Feather name="smartphone" size={20} color="#FFFFFF" />
          <Text style={styles.authButtonText}>Continue with Phone</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.authButton,
            styles.googleButton,
            (!googleEnabled || !request || googleLoading) && styles.disabledButton,
          ]}
          onPress={handleGooglePress}
          disabled={!googleEnabled || !request || googleLoading}
          activeOpacity={0.85}
        >
          {googleLoading ? (
            <ActivityIndicator color="#FFFFFF" size="small" />
          ) : (
            <GoogleIcon />
          )}
          <Text style={styles.authButtonText}>
            {googleEnabled ? "Continue with Google" : "Google — Not Available"}
          </Text>
        </TouchableOpacity>

        {Platform.OS === "ios" && (
          <TouchableOpacity
            style={[styles.authButton, styles.appleButton, appleLoading && styles.disabledButton]}
            onPress={handleApplePress}
            disabled={appleLoading}
            activeOpacity={0.85}
          >
            {appleLoading ? (
              <ActivityIndicator color="#000000" size="small" />
            ) : (
              <AppleIcon />
            )}
            <Text style={[styles.authButtonText, styles.appleButtonText]}>
              Continue with Apple
            </Text>
          </TouchableOpacity>
        )}

        <Text style={styles.disclaimer}>
          No real money. Just bragging rights.
        </Text>
      </View>
    </View>
  );
}

function GoogleIcon() {
  return (
    <View style={styles.googleIconContainer}>
      <Text style={styles.googleIconText}>G</Text>
    </View>
  );
}

function AppleIcon() {
  return (
    <View style={styles.appleIconContainer}>
      <Text style={styles.appleIconText}>🍎</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#1A1730",
    paddingHorizontal: 24,
    justifyContent: "space-between",
  },
  hero: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    paddingTop: 20,
  },
  iconImage: {
    width: 100,
    height: 100,
    borderRadius: 24,
    marginBottom: 4,
  },
  appName: {
    fontSize: 36,
    fontFamily: "PlusJakartaSans_700Bold",
    letterSpacing: -1,
  },
  appNameRep: {
    color: "#FFF8F5",
  },
  appNameTheW: {
    color: "#FF6B4F",
  },
  tagline: {
    color: "rgba(255,248,245,0.6)",
    fontSize: 16,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 24,
  },
  authSection: {
    gap: 12,
  },
  errorText: {
    color: "#FF4D6D",
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    marginBottom: 4,
  },
  authButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    backgroundColor: "#FF4D6D",
    borderRadius: 14,
    height: 52,
    paddingHorizontal: 20,
  },
  googleButton: {
    backgroundColor: "#4285F4",
  },
  appleButton: {
    backgroundColor: "#FFFFFF",
  },
  disabledButton: {
    opacity: 0.4,
  },
  authButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  appleButtonText: {
    color: "#000000",
  },
  disclaimer: {
    color: "rgba(255,248,245,0.3)",
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    marginTop: 4,
  },
  googleIconContainer: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  googleIconText: {
    color: "#4285F4",
    fontSize: 13,
    fontFamily: "Inter_700Bold",
  },
  appleIconContainer: {
    width: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  appleIconText: {
    fontSize: 16,
  },
});
