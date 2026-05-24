import { Feather } from "@expo/vector-icons";
import { authWithApple, authWithGoogle } from "@workspace/api-client-react";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Google from "expo-auth-session/providers/google";
import * as WebBrowser from "expo-web-browser";
import { router, type Href } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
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

const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID;
const GOOGLE_IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
const GOOGLE_ANDROID_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID;

function platformHasGoogleClientId(): boolean {
  if (Platform.OS === "ios") return !!GOOGLE_IOS_CLIENT_ID;
  if (Platform.OS === "android") return !!GOOGLE_ANDROID_CLIENT_ID;
  return !!GOOGLE_WEB_CLIENT_ID;
}

function getGoogleClientConfig() {
  if (Platform.OS === "ios") return { iosClientId: GOOGLE_IOS_CLIENT_ID! };
  if (Platform.OS === "android") return { androidClientId: GOOGLE_ANDROID_CLIENT_ID!, webClientId: GOOGLE_WEB_CLIENT_ID };
  return { webClientId: GOOGLE_WEB_CLIENT_ID };
}

interface GoogleAuthButtonProps {
  onError: (msg: string | null) => void;
  loginWithToken: ReturnType<typeof useUser>["loginWithToken"];
}

function GoogleAuthButton({ onError, loginWithToken }: GoogleAuthButtonProps) {
  const [loading, setLoading] = useState(false);
  const [, response, promptAsync] = Google.useIdTokenAuthRequest(getGoogleClientConfig());

  const handleSuccess = useCallback(
    async (idToken: string) => {
      setLoading(true);
      onError(null);
      try {
        const result = await authWithGoogle({ idToken });
        await loginWithToken(result.token, result.user);
        if (result.user.favoriteTeam) {
          router.replace("/(tabs)");
        } else {
          router.replace("/onboarding/team" as Href);
        }
      } catch {
        onError("Google sign-in failed. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    [loginWithToken, onError]
  );

  useEffect(() => {
    if (response?.type === "success") {
      const idToken = response.params.id_token;
      if (idToken) {
        void handleSuccess(idToken);
      } else {
        onError("Google sign-in failed. Please try again.");
      }
    } else if (response?.type === "error") {
      onError("Google sign-in failed. Please try again.");
    }
  }, [response, handleSuccess, onError]);

  return (
    <TouchableOpacity
      style={[styles.authButton, styles.googleButton, loading && styles.disabledButton]}
      onPress={() => {
        onError(null);
        void promptAsync();
      }}
      disabled={loading}
      activeOpacity={0.85}
    >
      {loading ? (
        <ActivityIndicator color="#1A1730" size="small" />
      ) : (
        <GoogleIcon />
      )}
      <Text style={[styles.authButtonText, styles.googleButtonText]}>
        Continue with Google
      </Text>
    </TouchableOpacity>
  );
}

export default function WelcomeScreen() {
  const insets = useSafeAreaInsets();
  const { loginWithToken } = useUser();
  const [appleLoading, setAppleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSplash, setShowSplash] = useState(true);

  const showGoogleButton = platformHasGoogleClientId();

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

        {showGoogleButton && (
          <GoogleAuthButton onError={setError} loginWithToken={loginWithToken} />
        )}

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
    backgroundColor: "#FFFFFF",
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
  googleButtonText: {
    color: "#1A1730",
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
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#4285F4",
    borderRadius: 3,
  },
  googleIconText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#FFFFFF",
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
