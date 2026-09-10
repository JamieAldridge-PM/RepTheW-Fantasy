import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from "@expo-google-fonts/inter";
import {
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from "@expo-google-fonts/plus-jakarta-sans";
import { SansitaSwashed_700Bold } from "@expo-google-fonts/sansita-swashed";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { reloadAppAsync } from "expo";
import { Stack, useRootNavigationState, useRouter, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect, useRef } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { setBaseUrl } from "@workspace/api-client-react";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ErrorFallback } from "@/components/ErrorFallback";
import { UserProvider, useUser } from "@/contexts/UserContext";
import { FeatureFlagsProvider } from "@/contexts/FeatureFlagsContext";

setBaseUrl(`https://${process.env.EXPO_PUBLIC_DOMAIN}`);

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();

type TargetRoute = "/onboarding" | "/onboarding/username" | "/onboarding/team" | "/(tabs)";

function getTargetRoute(
  user: ReturnType<typeof useUser>["user"],
  isLoading: boolean
): TargetRoute | null {
  if (isLoading) return null;
  if (!user) return "/onboarding";
  if (user.needsUsername) return "/onboarding/username";
  if (!user.favoriteTeam) return "/onboarding/team";
  return "/(tabs)";
}

function isAlreadyOnTarget(segments: string[], target: TargetRoute): boolean {
  if (target === "/(tabs)") return segments[0] === "(tabs)";
  if (target === "/onboarding/team")
    return segments[0] === "onboarding" && segments[1] === "team";
  if (target === "/onboarding/username")
    return segments[0] === "onboarding" && segments[1] === "username";
  if (target === "/onboarding")
    return (
      segments[0] === "onboarding" &&
      segments[1] !== "team" &&
      segments[1] !== "username"
    );
  return false;
}

export function RootLayoutNav() {
  const { user, isLoading } = useUser();
  const segments = useSegments();
  const router = useRouter();
  const navigationState = useRootNavigationState();
  const lastDispatchedRoute = useRef<TargetRoute | null>(null);

  const targetRoute = getTargetRoute(user, isLoading);
  const alreadyOnTarget =
    targetRoute !== null && isAlreadyOnTarget(segments, targetRoute);

  useEffect(() => {
    if (!navigationState?.key) return;
    if (targetRoute === null) return;
    if (alreadyOnTarget) {
      lastDispatchedRoute.current = null;
      return;
    }
    if (lastDispatchedRoute.current === targetRoute) return;
    lastDispatchedRoute.current = targetRoute;
    router.replace(targetRoute as never);
  }, [navigationState?.key, targetRoute, alreadyOnTarget]);

  if (isLoading) return null;
  if (targetRoute !== null && !alreadyOnTarget) return null;

  return (
    <Stack screenOptions={{ headerBackTitle: "Back" }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="onboarding" options={{ headerShown: false }} />
      <Stack.Screen name="join/[inviteCode]" options={{ headerShown: false }} />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    SansitaSwashed_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
    if (fontError) {
      // TODO: captureException(fontError) — wire up once error tracking (e.g. Sentry) is added
      console.error("[RootLayout] Font load failed:", fontError);
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  if (fontError) {
    return (
      <SafeAreaProvider>
        <ErrorFallback error={fontError} resetError={reloadAppAsync} />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <FeatureFlagsProvider>
            <UserProvider>
              <GestureHandlerRootView>
                <KeyboardProvider>
                  <RootLayoutNav />
                </KeyboardProvider>
              </GestureHandlerRootView>
            </UserProvider>
          </FeatureFlagsProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
