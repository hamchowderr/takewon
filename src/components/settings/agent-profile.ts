"use client";

import { useEffect, useState } from "react";

/** What the agent server has switched on (packages/agent takewon/profile.ts). */
export type AgentProfile = {
  defaultModel: string;
  webSearch: boolean;
  browser: "viewer" | "firecrawl" | false;
  helpers: string[];
  pictures: boolean;
  knowledge: boolean;
  threads: boolean;
  sandbox: boolean;
  studio: boolean;
  /** Takewon's own skills, the same for every team (an older agent server leaves it out). */
  builtInSkills?: Array<{ name: string; description: string }>;
};

/** Loading, the profile, or null when the agent server could not be reached. */
export type ProfileState =
  | { status: "loading" }
  | { status: "ready"; profile: AgentProfile }
  | {
      status: "unreachable";
    };

/** Reads the agent server's profile once, through the dashboard's own /api/agent-profile. */
export function useAgentProfile(): ProfileState {
  const [state, setState] = useState<ProfileState>({ status: "loading" });
  useEffect(() => {
    let live = true;
    fetch("/api/agent-profile", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const profile = (await response.json()) as AgentProfile;
        if (live) setState({ status: "ready", profile });
      })
      .catch(() => {
        if (live) setState({ status: "unreachable" });
      });
    return () => {
      live = false;
    };
  }, []);
  return state;
}

/** A model id as people read it: the name the team's list gives it, or the id without its provider. */
export function modelName(id: string, models: readonly { id: string; name: string }[]): string {
  return models.find((model) => model.id === id)?.name ?? id.split("/").pop() ?? id;
}
