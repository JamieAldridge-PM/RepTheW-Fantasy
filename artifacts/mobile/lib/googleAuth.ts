export type GoogleAuthPlatform = "ios" | "android" | "web";

export interface GoogleClientIds {
  web?: string;
  ios?: string;
  android?: string;
}

/**
 * Read public OAuth client IDs once from Expo's build-time environment.
 * OAuth client IDs identify the app and are safe to include in a mobile bundle.
 */
export const configuredGoogleClientIds: GoogleClientIds = {
  web: process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID,
  ios: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
  android: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
};

export function hasGoogleClientId(
  platform: GoogleAuthPlatform,
  clientIds: GoogleClientIds = configuredGoogleClientIds
): boolean {
  return Boolean(clientIds[platform]?.trim());
}

/**
 * Build the exact Expo Auth Session configuration for the active platform.
 * The caller should only render the Google button when `hasGoogleClientId`
 * returns true for the same platform.
 */
export function getGoogleClientConfig(
  platform: GoogleAuthPlatform,
  clientIds: GoogleClientIds = configuredGoogleClientIds
) {
  if (platform === "ios") {
    return { iosClientId: clientIds.ios ?? "" };
  }

  if (platform === "android") {
    return {
      androidClientId: clientIds.android ?? "",
      webClientId: clientIds.web,
    };
  }

  return { webClientId: clientIds.web ?? "" };
}