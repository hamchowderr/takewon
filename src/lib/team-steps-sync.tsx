"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

const TeamStepsVersion = createContext("");

/**
 * Tells the step catalog in the browser about the team's own steps (the ones the agent
 * wrote), so the canvas, the step picker and the step panel know them like any other.
 * Nothing is drawn afresh: what reads the catalog calls `useTeamStepsVersion` and is
 * drawn again when the list changes, keeping anything not yet saved.
 *
 * The catalog (every step and its input rules, about 600 KB of script) is fetched only
 * when the list arrives, so pages that never read it, like Home, don't download it first.
 */
export function TeamStepsSync({
  organizationId,
  children,
}: {
  organizationId: string;
  children: ReactNode;
}) {
  const list = useQuery(api.automations.teamSteps.list, { organizationId });
  const [version, setVersion] = useState("");
  useEffect(() => {
    if (list === undefined) return;
    let current = true;
    void import("@takewon/step-catalog").then(({ setTeamSteps, TEAM_STEP_PREFIX }) => {
      if (!current) return;
      setTeamSteps(
        list.map((step) => ({
          id: step.stepId.slice(TEAM_STEP_PREFIX.length),
          title: step.title,
          description: step.description,
          blanks: step.blanks,
          primary: step.primary,
          request: step.request,
        })),
      );
      setVersion(list.map((step) => `${step.stepId}:${step.updatedAt}`).join(","));
    });
    return () => {
      current = false;
    };
  }, [list]);
  return <TeamStepsVersion.Provider value={version}>{children}</TeamStepsVersion.Provider>;
}

/** Draws the caller again whenever the team's own steps change. */
export function useTeamStepsVersion(): string {
  return useContext(TeamStepsVersion);
}
