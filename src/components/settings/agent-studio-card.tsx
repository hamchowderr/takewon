"use client";

import { ExternalLink } from "lucide-react";
import { useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useStandalone } from "@/hooks/use-narrow";
import { useActiveTeam } from "@/lib/team-context";

import type { ProfileState } from "./agent-profile";
import { SettingsSection } from "./settings-shell";

/** What Studio is for, in the words of what someone running the copy would do there. */
const IN_STUDIO = [
  {
    title: "Editor",
    text: "Change how the agent is told to work. Save a draft, try it in Studio's own chat, then publish it: every chat in the app uses it from the next message. Tool picks made here apply only in Studio's own chat.",
  },
  {
    title: "Prompt Blocks",
    text: "Pieces of instructions you can reuse, and show only when a condition holds, such as for one team.",
  },
  {
    title: "Traces And Logs",
    text: "Every chat step by step: which tools it called, what came back, how long it took and the tokens it used.",
  },
  {
    title: "Memory And Knowledge",
    text: "The threads, the notes it keeps and the pages it reads.",
  },
  {
    title: "Datasets And Experiments",
    text: "Run the same questions against a change before you publish it, and compare the answers.",
  },
];

const PROBLEMS: Record<string, string> = {
  "not-allowed": "Only a team owner or admin on a self-hosted copy can open Studio.",
  "no-address":
    "The dashboard doesn't know the agent server's address. Set AGENT_URL on Convex, then try again.",
  "no-secret":
    "Studio needs a signed sign-in. Set MASTRA_JWT_SECRET on the web app and the agent server, then try again.",
};

/** The address's `studio` note is read once; nothing changes it while the page is open. */
const noChanges = () => () => {};

/**
 * Settings → Agent → Studio, for whoever runs this copy: what Mastra Studio is for and a
 * button that opens it signed in (/api/agent-studio). Studio changes the agent for every
 * team on the server, so the page says so before anyone opens it.
 */
export function AgentStudioCard({
  state,
  address,
}: {
  state: ProfileState;
  /** Studio's address, from agentStudio.access; null when AGENT_URL is unset. */
  address: string | null;
}) {
  const team = useActiveTeam();
  const standalone = useStandalone();
  // Set by /api/agent-studio when it sends someone back instead of to Studio.
  const problem = useSyncExternalStore(
    noChanges,
    () => new URLSearchParams(window.location.search).get("studio"),
    () => null,
  );
  const on = state.status === "ready" && state.profile.studio;

  return (
    <div className="flex flex-col gap-10">
      <SettingsSection
        title="Mastra Studio"
        description="The workshop the agent is built in. What you change there applies to every team on this copy, so try a change as a draft before you publish it."
      >
        <ul className="flex flex-col gap-4">
          {IN_STUDIO.map((item) => (
            <li key={item.title} className="flex flex-col gap-0.5">
              <span className="text-sm font-medium">{item.title}</span>
              <span className="text-muted-foreground text-sm text-pretty">{item.text}</span>
            </li>
          ))}
        </ul>
      </SettingsSection>

      <div className="flex flex-col gap-3">
        {problem && PROBLEMS[problem] && (
          <p role="alert" className="text-destructive text-sm">
            {PROBLEMS[problem]}
          </p>
        )}
        {state.status === "loading" ? (
          <Skeleton className="h-9 w-36 rounded-lg" />
        ) : on && address ? (
          <div className="flex flex-col items-start gap-2">
            <Button asChild>
              <a
                href={`/api/agent-studio?team=${encodeURIComponent(team.id)}`}
                // An app added to the Home Screen keeps its sign-in to itself: a new tab
                // would open in the browser, so there Studio opens in the app instead.
                target={standalone ? undefined : "_blank"}
                rel="noopener"
              >
                Open Studio
                <ExternalLink />
              </a>
            </Button>
            <span className="text-muted-foreground text-sm">
              {standalone ? "Opens here" : "Opens in a new tab"}, signed in for 8 hours.
            </span>
          </div>
        ) : on ? (
          <p className="text-muted-foreground text-sm text-pretty">{PROBLEMS["no-address"]}</p>
        ) : (
          <div className="bg-surface flex flex-col gap-2 rounded-xl p-4 text-sm">
            <span className="font-medium">Studio is off on your agent server</span>
            <span className="text-muted-foreground text-pretty">
              Set <code className="bg-muted rounded px-1 font-mono text-xs">AGENT_STUDIO=true</code>{" "}
              on the agent server and restart it. Studio then answers at its address under{" "}
              <code className="bg-muted rounded px-1 font-mono text-xs">/studio</code>, and only
              someone the dashboard signs in can use it.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
