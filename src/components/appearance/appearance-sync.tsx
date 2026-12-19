"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { useEffect } from "react";

import { applyAppearance, fullAppearance, rememberAppearance } from "@/lib/appearance";

/**
 * Keeps the page in the signed-in person's look, from their account, so it follows them to
 * any computer and changes the moment they change it on another. Draws nothing.
 */
export function AppearanceSync() {
  const saved = useQuery(api.team.profiles.appearance, {});
  useEffect(() => {
    if (!saved) return;
    const look = fullAppearance(saved);
    applyAppearance(look);
    rememberAppearance(look);
  }, [saved]);
  return null;
}
