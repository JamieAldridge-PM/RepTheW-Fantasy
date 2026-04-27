export type SlotType = "guard" | "post" | "flex";

export const SLOT_LABEL: Record<SlotType, string> = {
  guard: "Guard",
  post: "Post",
  flex: "Flex",
};

export const SLOT_BADGE: Record<SlotType, string> = {
  guard: "G",
  post: "P",
  flex: "FX",
};

export const SLOT_COLOR: Record<SlotType, string> = {
  guard: "#2563EB",
  post: "#16A34A",
  flex: "#7C3AED",
};

export const SLOT_TIER_LABEL: Record<SlotType, string> = {
  guard: "Elite or Star only (T1–T2)",
  post: "Elite or Star only (T1–T2)",
  flex: "Starter or Value only (T3–T4)",
};
