import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";

const mockPatchUsername = jest.fn();
const mockUpdateSessionUsername = jest.fn();

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock("@/contexts/UserContext", () => ({
  useUser: () => ({
    user: {
      userId: 7,
      username: "phone5551234567",
      favoriteTeam: "CHI",
      globalOptIn: true,
      token: "test-token",
    },
    logout: jest.fn(),
    updateGlobalOptIn: jest.fn(),
    updateUsername: mockUpdateSessionUsername,
  }),
}));

jest.mock("@/components/MiniSparkline", () => ({
  MiniSparkline: () => null,
}));

jest.mock("@workspace/api-client-react", () => {
  class ApiError extends Error {
    status: number;
    constructor(status: number) {
      super("API error");
      this.status = status;
    }
  }

  return {
    ApiError,
    useGetProfileStats: () => ({ data: null, isLoading: false }),
    useGetLineupHistory: () => ({ data: [], isLoading: false }),
    useGetMyFuturesPicks: () => ({ data: [], isLoading: false }),
    useUpdateGlobalOptIn: () => ({ mutate: jest.fn() }),
    useUpdateUsername: () => ({ mutate: mockPatchUsername, isPending: false }),
  };
});

import ProfileScreen from "../(tabs)/profile";

describe("profile username editor", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("saves a normalized username and updates the current session", async () => {
    mockPatchUsername.mockImplementation((_input, options) => {
      options.onSuccess({ username: "court_fan" });
    });

    const screen = render(<ProfileScreen />);
    fireEvent.press(screen.getByLabelText("Edit username"));
    fireEvent.changeText(screen.getByLabelText("Username"), "Court_Fan");
    fireEvent.press(screen.getByText("Save username"));

    expect(mockPatchUsername).toHaveBeenCalledWith(
      { data: { username: "court_fan" } },
      expect.any(Object)
    );
    await waitFor(() =>
      expect(mockUpdateSessionUsername).toHaveBeenCalledWith("court_fan")
    );
  });

  it("shows a duplicate username error", async () => {
    const { ApiError } = jest.requireMock("@workspace/api-client-react");
    mockPatchUsername.mockImplementation((_input, options) => {
      options.onError(new ApiError(409));
    });

    const screen = render(<ProfileScreen />);
    fireEvent.press(screen.getByLabelText("Edit username"));
    fireEvent.changeText(screen.getByLabelText("Username"), "taken_name");
    fireEvent.press(screen.getByText("Save username"));

    await waitFor(() =>
      expect(screen.getByText("That username is already taken.")).toBeTruthy()
    );
  });
});