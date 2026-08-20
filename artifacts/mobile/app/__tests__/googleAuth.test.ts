import {
  getGoogleClientConfig,
  hasGoogleClientId,
  type GoogleClientIds,
} from "@/lib/googleAuth";

const configuredIds: GoogleClientIds = {
  web: "web-client.apps.googleusercontent.com",
  ios: "ios-client.apps.googleusercontent.com",
};

describe("Google OAuth platform configuration", () => {
  it("uses the iOS client ID for iOS ID token requests", () => {
    expect(getGoogleClientConfig("ios", configuredIds)).toEqual({
      iosClientId: "ios-client.apps.googleusercontent.com",
    });
  });

  it("uses the web client ID for web ID token requests", () => {
    expect(getGoogleClientConfig("web", configuredIds)).toEqual({
      webClientId: "web-client.apps.googleusercontent.com",
    });
  });

  it("only shows a Google button for platforms that have a client ID", () => {
    expect(hasGoogleClientId("ios", configuredIds)).toBe(true);
    expect(hasGoogleClientId("web", configuredIds)).toBe(true);
    expect(hasGoogleClientId("android", configuredIds)).toBe(false);
  });
});