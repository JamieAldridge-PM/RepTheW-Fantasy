jest.mock("@workspace/api-client-react", () => ({
  setBaseUrl: jest.fn(),
  setAuthTokenGetter: jest.fn(),
}));

jest.mock("expo-splash-screen", () => ({
  preventAutoHideAsync: jest.fn(),
  hideAsync: jest.fn(),
}));

jest.mock("expo-router", () => {
  const Screen = () => null;
  const Stack = (_props: { children?: React.ReactNode }) => null;
  Stack.Screen = Screen;
  return {
    useRouter: jest.fn(),
    useSegments: jest.fn(),
    useRootNavigationState: jest.fn(() => ({ key: "root-navigation" })),
    Stack,
  };
});

jest.mock("@/contexts/UserContext", () => ({
  useUser: jest.fn(),
  UserProvider: ({ children }: { children?: React.ReactNode }) => children,
}));

jest.mock("react-native-keyboard-controller", () => ({
  KeyboardProvider: ({ children }: { children?: React.ReactNode }) => children,
}));

jest.mock("@expo-google-fonts/inter", () => ({
  Inter_400Regular: "Inter_400Regular",
  Inter_500Medium: "Inter_500Medium",
  Inter_600SemiBold: "Inter_600SemiBold",
  Inter_700Bold: "Inter_700Bold",
  useFonts: jest.fn(() => [true, null]),
}));

jest.mock("@expo-google-fonts/plus-jakarta-sans", () => ({
  PlusJakartaSans_600SemiBold: "PlusJakartaSans_600SemiBold",
  PlusJakartaSans_700Bold: "PlusJakartaSans_700Bold",
}));

jest.mock("@expo-google-fonts/sansita-swashed", () => ({
  SansitaSwashed_700Bold: "SansitaSwashed_700Bold",
}));

jest.mock("@/components/ErrorBoundary", () => ({
  ErrorBoundary: ({ children }: { children?: React.ReactNode }) => children,
}));

import React from "react";
import TestRenderer from "react-test-renderer";
import { useRouter, useSegments } from "expo-router";
import { useUser } from "@/contexts/UserContext";
import { RootLayoutNav } from "../_layout";

type UserSession = {
  userId: number;
  username: string;
  favoriteTeam: string | null;
  needsUsername?: boolean;
  token: string;
};

const mockReplace = jest.fn();

function setupMocks({
  user,
  segments,
}: {
  user: UserSession | null;
  segments: string[];
}) {
  (useUser as jest.Mock).mockReturnValue({ user, isLoading: false });
  (useSegments as jest.Mock).mockReturnValue(segments);
  (useRouter as jest.Mock).mockReturnValue({ replace: mockReplace });
}

function renderNav() {
  TestRenderer.act(() => {
    TestRenderer.create(<RootLayoutNav />);
  });
}

describe("RootLayoutNav auth-state transitions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("redirects unauthenticated user to /onboarding when not in onboarding segment", () => {
    setupMocks({ user: null, segments: ["(tabs)"] });
    renderNav();
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith("/onboarding");
  });

  it("redirects unauthenticated user on /onboarding/team back to /onboarding root", () => {
    setupMocks({ user: null, segments: ["onboarding", "team"] });
    renderNav();
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith("/onboarding");
  });

  it("redirects authenticated user with no favoriteTeam to /onboarding/team", () => {
    setupMocks({
      user: { userId: 1, username: "tester", favoriteTeam: null, token: "tok" },
      segments: ["(tabs)"],
    });
    renderNav();
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith("/onboarding/team");
  });

  it("redirects a new phone user to username selection before team selection", () => {
    setupMocks({
      user: {
        userId: 1,
        username: "155501000011234",
        favoriteTeam: null,
        needsUsername: true,
        token: "tok",
      },
      segments: ["onboarding", "team"],
    });
    renderNav();
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith("/onboarding/username");
  });

  it("redirects fully onboarded user in /onboarding to /(tabs)", () => {
    setupMocks({
      user: {
        userId: 1,
        username: "tester",
        favoriteTeam: "LA Sparks",
        token: "tok",
      },
      segments: ["onboarding"],
    });
    renderNav();
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith("/(tabs)");
  });

  it("does not redirect when fully onboarded user is already in /(tabs)", () => {
    setupMocks({
      user: {
        userId: 1,
        username: "tester",
        favoriteTeam: "LA Sparks",
        token: "tok",
      },
      segments: ["(tabs)"],
    });
    renderNav();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
