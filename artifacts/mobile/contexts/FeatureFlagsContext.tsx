import React, {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";

export interface FeatureFlags {
  futures_enabled: boolean;
}

const LOCAL_DEV_FLAGS: FeatureFlags = {
  futures_enabled: process.env.EXPO_PUBLIC_FUTURES_ENABLED === "true",
};

interface FeatureFlagsContextValue {
  flags: FeatureFlags;
  isLoading: boolean;
}

const FeatureFlagsContext = createContext<FeatureFlagsContextValue>({
  flags: LOCAL_DEV_FLAGS,
  isLoading: true,
});

const API_BASE = `https://${process.env.EXPO_PUBLIC_DOMAIN}`;

export function FeatureFlagsProvider({ children }: { children: React.ReactNode }) {
  const [flags, setFlags] = useState<FeatureFlags>(LOCAL_DEV_FLAGS);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function fetchFlags() {
      try {
        const res = await fetch(`${API_BASE}/api/feature-flags`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { flags: Record<string, boolean> };
        if (cancelled) return;
        setFlags({
          futures_enabled: data.flags["futures_enabled"] ?? LOCAL_DEV_FLAGS.futures_enabled,
        });
      } catch {
        // Remote fetch failed — keep local dev override values
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    fetchFlags();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <FeatureFlagsContext.Provider value={{ flags, isLoading }}>
      {children}
    </FeatureFlagsContext.Provider>
  );
}

export function useFeatureFlags(): FeatureFlagsContextValue {
  return useContext(FeatureFlagsContext);
}
