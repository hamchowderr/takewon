"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { useState, useSyncExternalStore } from "react";

import { useAgentProfile } from "@/components/settings/agent-profile";
import { SettingsTabs } from "@/components/settings/settings-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent } from "@/components/ui/tabs";
import { useStandalone } from "@/hooks/use-narrow";
import { useActiveTeam } from "@/lib/team-context";

import { AgentHeader, VersionsPanel } from "./agent-header";
import { InstructionsTab } from "./instructions-tab";
import { KnowledgeTab } from "./knowledge-tab";
import { SkillsTab } from "./skills-tab";
import { AGENT_SERVER_DOCS, ToolsTab } from "./tools-tab";
import { type TryFocus, TryItPanel } from "./try-it-panel";

/** Why Studio did not open: /api/agent-studio sends people back with `?studio=`. */
const STUDIO_PROBLEMS: Record<string, string> = {
  "not-allowed": "Only a team owner or admin on a self-hosted copy can open Studio.",
  "no-address": "Studio could not open: this copy does not know where its agent server is yet.",
  "no-secret":
    "Studio could not open: the web app and the agent server do not share a sign-in secret yet.",
};

// The address's `studio` note is read once; nothing changes it while the page is open.
const noChanges = () => () => {};
const studioNote = () => new URLSearchParams(window.location.search).get("studio");

/**
 * The Agent page: Takewon as the team set it up. Its instructions, its skills (made by
 * Takewon in a chat, or added from the skills.sh library after the skill check), what it
 * reads, the tools it may use and every version the team published. Changes go into a draft
 * the agent does not use until an owner or admin publishes it; the Try It panel on the
 * right chats with the draft (or a version) first, making nothing.
 */
export function AgentView() {
  const team = useActiveTeam();
  const agent = useQuery(api.agent.teamAgent.get, { organizationId: team.id });
  const studio = useQuery(api.agent.agentStudio.access, { organizationId: team.id });
  const profile = useAgentProfile();
  const standalone = useStandalone();
  // What the Try It panel is for: trying, or asking Takewon to make or change a skill.
  const [focus, setFocus] = useState<TryFocus>({ kind: "try" });
  // Versions open in the column on the right, in place of Try It, so nothing covers the page.
  const [versions, setVersions] = useState(false);
  const studioProblem = useSyncExternalStore(noChanges, studioNote, () => null);

  const studioHref =
    studio?.canOpen && profile.status === "ready" && profile.profile.studio
      ? { href: `/api/agent-studio?team=${encodeURIComponent(team.id)}`, newTab: !standalone }
      : undefined;

  return (
    <div className="flex flex-col gap-8 lg:flex-row lg:items-stretch lg:gap-0">
      <div className="flex min-w-0 flex-1 flex-col gap-8 lg:pr-10">
        <AgentHeader
          agent={agent ?? undefined}
          studioHref={studioHref}
          versionsOpen={versions}
          onVersions={() => setVersions((open) => !open)}
        />

        {studioProblem && STUDIO_PROBLEMS[studioProblem] && (
          <p role="alert" className="text-sm text-pretty">
            {STUDIO_PROBLEMS[studioProblem]}
            {studioProblem !== "not-allowed" && (
              <>
                {" "}
                <a
                  href={AGENT_SERVER_DOCS}
                  target="_blank"
                  rel="noopener"
                  className="font-medium underline underline-offset-4"
                >
                  See how to set it up
                </a>
              </>
            )}
          </p>
        )}

        {!agent || !studio ? (
          <div className="flex flex-col gap-3" aria-label="Loading the agent">
            <Skeleton className="h-8 w-80" />
            <Skeleton className="h-40 w-full rounded-xl" />
          </div>
        ) : (
          <SettingsTabs
            label="Agent"
            tabs={[
              { id: "instructions", label: "Instructions" },
              {
                id: "skills",
                label: "Skills",
                mark: <TabCount n={agent.content.skills.length} />,
              },
              { id: "knowledge", label: "Knowledge" },
              { id: "tools", label: "Tools" },
            ]}
          >
            <TabsContent value="instructions">
              <InstructionsTab
                key={`${agent.published ?? 0}:${agent.draftAt ?? 0}`}
                agent={agent}
              />
            </TabsContent>
            <TabsContent value="skills">
              <SkillsTab
                agent={agent}
                builtIn={profile.status === "ready" ? (profile.profile.builtInSkills ?? []) : []}
                onFocus={setFocus}
              />
            </TabsContent>
            <TabsContent value="knowledge">
              <KnowledgeTab />
            </TabsContent>
            <TabsContent value="tools">
              <ToolsTab state={profile} edition={studio.edition} canManageServer={studio.canOpen} />
            </TabsContent>
          </SettingsTabs>
        )}
      </div>

      {/* The preview sits beside the settings, as in GPT Builder and Intercom Fin: one
        quiet line between them, and it stays in view while the settings scroll. */}
      <aside
        aria-label={versions && agent ? "Versions" : "Try It"}
        className="flex h-[36rem] min-h-0 shrink-0 flex-col lg:sticky lg:top-0 lg:-mr-4 lg:-mb-4 lg:h-[calc(100svh-4.75rem)] lg:w-[27rem] lg:border-l"
      >
        {versions && agent && <VersionsPanel agent={agent} onClose={() => setVersions(false)} />}
        {/* Kept mounted under Versions, so a conversation in Try It is still there after. */}
        <div className={versions && agent ? "hidden" : "contents"}>
          <TryItPanel
            published={agent?.published ?? null}
            hasDraft={agent?.hasDraft ?? false}
            skills={agent?.content.skills.map((skill) => skill.name) ?? []}
            focus={focus}
            onFocus={setFocus}
          />
        </div>
      </aside>
    </div>
  );
}

/** How many are in a tab, after its name. Nothing when there are none. */
function TabCount({ n }: { n: number }) {
  if (n === 0) return null;
  return (
    <span aria-hidden="true" className="text-muted-foreground tabular-nums">
      {n}
    </span>
  );
}
