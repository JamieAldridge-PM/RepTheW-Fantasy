import AsyncStorage from "@react-native-async-storage/async-storage";
import { setAuthTokenGetter } from "@workspace/api-client-react";
import type { User } from "@workspace/api-client-react";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

export interface UserSession {
  userId: number;
  username: string;
  favoriteTeam: string | null;
  globalOptIn: boolean;
  needsUsername: boolean;
  token: string;
}

interface UserContextValue {
  user: UserSession | null;
  isLoading: boolean;
  loginWithToken: (token: string, apiUser: User, needsUsername?: boolean) => Promise<void>;
  updateUsername: (username: string) => void;
  updateFavoriteTeam: (team: string) => void;
  updateGlobalOptIn: (optIn: boolean) => void;
  logout: () => Promise<void>;
}

const UserContext = createContext<UserContextValue | null>(null);

const STORAGE_KEY = "wnba_user_session_v2";

export function UserProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw) as UserSession;
          setUser(parsed);
          setAuthTokenGetter(() => parsed.token);
        }
      })
      .catch(() => {})
      .finally(() => setIsLoading(false));
  }, []);

  const loginWithToken = useCallback(async (token: string, apiUser: User, needsUsername = false) => {
    const session: UserSession = {
      userId: apiUser.id,
      username: apiUser.username,
      favoriteTeam: apiUser.favoriteTeam ?? null,
      globalOptIn: apiUser.globalOptIn ?? true,
      needsUsername,
      token,
    };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    setAuthTokenGetter(() => token);
    setUser(session);
  }, []);

  const updateFavoriteTeam = useCallback((team: string) => {
    setUser((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, favoriteTeam: team };
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated)).catch(() => {});
      return updated;
    });
  }, []);

  const updateUsername = useCallback((username: string) => {
    setUser((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, username, needsUsername: false };
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated)).catch(() => {});
      return updated;
    });
  }, []);

  const updateGlobalOptIn = useCallback((optIn: boolean) => {
    setUser((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, globalOptIn: optIn };
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated)).catch(() => {});
      return updated;
    });
  }, []);

  const logout = useCallback(async () => {
    await AsyncStorage.removeItem(STORAGE_KEY);
    setAuthTokenGetter(null);
    setUser(null);
  }, []);

  return (
    <UserContext.Provider value={{ user, isLoading, loginWithToken, updateUsername, updateFavoriteTeam, updateGlobalOptIn, logout }}>
      {children}
    </UserContext.Provider>
  );
}

export function useUser(): UserContextValue {
  const ctx = useContext(UserContext);
  if (!ctx) throw new Error("useUser must be used within UserProvider");
  return ctx;
}
