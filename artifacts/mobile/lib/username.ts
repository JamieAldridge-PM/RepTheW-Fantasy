export const USERNAME_ERROR =
  "Use 3–20 lowercase letters, numbers, or underscores.";

export function normalizeUsername(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20);
}

export function isValidUsername(value: string): boolean {
  return /^[a-z0-9_]{3,20}$/.test(value.trim().toLowerCase());
}