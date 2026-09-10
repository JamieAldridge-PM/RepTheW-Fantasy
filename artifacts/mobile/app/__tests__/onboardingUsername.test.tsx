import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

const mockPatchUsername = jest.fn();
const mockUpdateUsername = jest.fn();

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock("expo-router", () => ({
  router: { replace: jest.fn() },
}));

jest.mock("@/contexts/UserContext", () => ({
  useUser: () => ({ updateUsername: mockUpdateUsername }),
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
    useUpdateUsername: () => ({
      mutate: mockPatchUsername,
      isPending: false,
    }),
  };
});

import UsernameScreen from "../onboarding/username";

describe("new-user username onboarding", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("normalizes and saves the username before continuing to team selection", async () => {
    mockPatchUsername.mockImplementation((_input, options) => {
      options.onSuccess({ username: "courtfan" });
    });

    const screen = render(<UsernameScreen />);
    fireEvent.changeText(screen.getByLabelText("Username"), "Court-Fan");
    fireEvent.press(screen.getByLabelText("Continue with username"));

    expect(mockPatchUsername).toHaveBeenCalledWith(
      { data: { username: "courtfan" } },
      expect.any(Object)
    );
    await waitFor(() => {
      expect(mockUpdateUsername).toHaveBeenCalledWith("courtfan");
      expect(router.replace).toHaveBeenCalledWith("/onboarding/team");
    });
  });

  it("shows duplicate-name feedback and stays on the screen", async () => {
    const { ApiError } = jest.requireMock("@workspace/api-client-react");
    mockPatchUsername.mockImplementation((_input, options) => {
      options.onError(new ApiError(409));
    });

    const screen = render(<UsernameScreen />);
    fireEvent.changeText(screen.getByLabelText("Username"), "taken_name");
    fireEvent.press(screen.getByLabelText("Continue with username"));

    await waitFor(() =>
      expect(screen.getByText("That username is already taken.")).toBeTruthy()
    );
    expect(mockUpdateUsername).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });
});