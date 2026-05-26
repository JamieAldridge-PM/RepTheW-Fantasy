const flags: Record<string, boolean> = {
  futures_enabled: process.env.FEATURE_FLAGS_FUTURES_ENABLED === "true",
};

export function getFlags(): Record<string, boolean> {
  return { ...flags };
}

export function setFlags(updates: Record<string, boolean>): void {
  for (const [key, value] of Object.entries(updates)) {
    if (typeof value === "boolean") {
      flags[key] = value;
    }
  }
}
