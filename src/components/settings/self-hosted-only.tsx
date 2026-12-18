"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";

import { SettingsLoading } from "./settings-shell";

/** Where a hosted customer lands when they open a page only a self-hosted copy has. */
export const HOSTED_LANDING = "/settings/account";

/**
 * A settings page only a self-hosted copy has. On the hosted app it is not in the menu,
 * and an old link or bookmark to it moves on to the person's account instead.
 */
export function SelfHostedOnly({ children }: { children: ReactNode }) {
  const settings = useQuery(api.team.settings.get);
  const router = useRouter();
  const hosted = settings?.edition === "hosted";
  useEffect(() => {
    if (hosted) router.replace(HOSTED_LANDING);
  }, [hosted, router]);
  if (settings === undefined || hosted) return <SettingsLoading />;
  return <>{children}</>;
}
