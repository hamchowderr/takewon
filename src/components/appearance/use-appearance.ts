"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { useState } from "react";

import { type Appearance, fullAppearance, rememberedAppearance } from "@/lib/appearance";

/**
 * The signed-in person's look: from their account, or the one this browser kept until the
 * account answers, so the sidebar is drawn in its own style from the first paint.
 */
export function useAppearance(): Appearance {
  const saved = useQuery(api.team.profiles.appearance, {});
  const [kept] = useState(() =>
    typeof window === "undefined" ? fullAppearance({}) : rememberedAppearance(),
  );
  return saved ? fullAppearance(saved) : kept;
}
