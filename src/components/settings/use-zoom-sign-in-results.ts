"use client";

import { api } from "@convex/_generated/api";
import { useAction } from "convex/react";
import { useCallback } from "react";

import { type SignInResults, useSignInResult } from "@/lib/use-sign-in-result";

/** What Settings says when Zoom sends someone back, by the result in the address. */
const ZOOM_RESULTS: SignInResults = {
  connected: { ok: true, text: "Your Zoom is connected" },
  account_connected: {
    ok: true,
    text: "The whole Zoom account is connected. Every host's recordings now come in",
  },
  account_taken: {
    ok: false,
    text: "That Zoom account is already connected as a whole to another team.",
  },
  not_manager: {
    ok: false,
    text: "Only a team owner or admin can connect a whole Zoom account.",
  },
  taken: { ok: false, text: "That Zoom account is already connected to another team." },
  taken_here: {
    ok: false,
    text: "Someone else on the team has already connected that Zoom account.",
  },
  not_member: { ok: false, text: "You are no longer on this team." },
  not_ready: { ok: false, text: "Zoom is not set up on this dashboard yet." },
  refused: { ok: false, text: "Zoom did not finish signing you in. Try again." },
  unreachable: { ok: false, text: "Zoom could not be reached. Try again in a minute." },
};

/**
 * Coming back from Zoom to the Zoom card: a member's own Zoom (`?zoom=`) or a whole
 * account (`?zoomAccount=`, the admin app), each put on the team once linked.
 */
export function useZoomSignInResults(organizationId: string) {
  const attach = useAction(api.integrations.zoom.attach);
  const attachMine = useCallback(() => attach({ organizationId }), [attach, organizationId]);
  const attachWhole = useCallback(
    () => attach({ organizationId, wholeAccount: true }),
    [attach, organizationId],
  );
  useSignInResult("zoom", ZOOM_RESULTS, attachMine);
  useSignInResult("zoomAccount", ZOOM_RESULTS, attachWhole);
}
