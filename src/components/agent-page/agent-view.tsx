"use client";

import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { ExternalLink } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { AgentAbilities } from "@/components/settings/agent-abilities";
import { useAgentProfile } from "@/components/settings/agent-profile";
import { SettingsTabs } from "@/components/settings/settings-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent } from "@/components/ui/tabs";
import { useStandalone } from "@/hooks/use-narrow";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import { HistoryTab } from "./history-tab";
import { InstructionsTab } from "./instructions-tab";
import { KnowledgeTab } from "./knowledge-tab";
import { SkillsTab } from "./skills-tab";
import { type TryFocus, TryItPanel } from "./try-it-panel";
import type { LoadedAgent } from "./types";

/** Why Studio did not open: /api/agent-studio sends people back with `?studio=`. */
const STUDIO_PROBLEMS: Record<string, string> = {
  "not-allowed": "Only a team owner or admin on a self-hosted copy can open Studio.",
  "no-address":
    "Studio needs the agent server's address. Set AGENT_URL on the Convex backend, then try again.",
  "no-secret":
    "Studio needs a signed sign-in. Set MASTRA_JWT_SECRET on the web app and the agent server, then try again.",
};

// The address's `studio` note is read once; nothing changes it while the page is open.
const noChanges = () => () => {};
const studioNote = () => new URLSearchParams(window.location.search).get("studio");

/**
 * The Agent page: Takewon as the team set it up. Its instructions, its skills (made by
 * Takewon in a chat, or added from the skills.sh library after the skill check), what it
 * reads, what it can do and every version the team published. Changes go into a draft
 * the agent does not use until an owner or admin publishes it; the Try It panel on the
 * right chats with the draft (or a version) first, making nothing.
 */
export function AgentView() {
  const team = useActiveTeam();
  const agent = useQuery(api.teamAgent.get, { organizationId: team.id });
  const studio = useQuery(api.agentStudio.access, { organizationId: team.id });
  const profile = useAgentProfile();
  const standalone = useStandalone();
  // What the Try It panel is for: trying, or asking Takewon to make or change a skill.
  const [focus, setFocus] = useState<TryFocus>({ kind: "try" });
  const studioProblem = useSyncExternalStore(noChanges, studioNote, () => null);
  const studioOff = studio?.canOpen && profile.status === "ready" && !profile.profile.studio;

  return (
    <div className="flex flex-col gap-8 lg:flex-row lg:items-start">
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">Agent</h1>
            <p className="text-muted-foreground max-w-prose text-sm text-pretty">
              Takewon, as {team.name} set it up. Anyone on the team can see it; owners and admins
              change it.
            </p>
          </div>
          {studio?.canOpen && profile.status === "ready" && profile.profile.studio && (
            <Button asChild variant="secondary">
              <a
                href={`/api/agent-studio?team=${encodeURIComponent(team.id)}`}
                // An app added to the Home Screen keeps its sign-in to itself: a new tab
                // would open in the browser, so there Studio opens in the app instead.
                target={standalone ? undefined : "_blank"}
                rel="noopener"
              >
                Open In Studio
                <ExternalLink />
              </a>
            </Button>
          )}
        </div>

        {studioProblem && STUDIO_PROBLEMS[studioProblem] && (
          <p role="alert" className="bg-surface rounded-xl px-4 py-3 text-sm text-pretty">
            {STUDIO_PROBLEMS[studioProblem]}
          </p>
        )}
        {studioOff && (
          <p className="text-muted-foreground text-sm text-pretty">
            Mastra Studio is off on your agent server. Set{" "}
            <code className="bg-muted rounded px-1 font-mono text-xs">AGENT_STUDIO=true</code> there
            and restart it to open it from here. It changes the agent for every team on this copy.
          </p>
        )}

        {!agent || !studio ? (
          <div className="flex flex-col gap-3" aria-label="Loading the agent">
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-4 w-80" />
            <Skeleton className="h-40 w-full rounded-xl" />
          </div>
        ) : (
          <>
            {agent.hasDraft && <PublishBar agent={agent} />}
            <SettingsTabs
              label="Agent"
              tabs={[
                { id: "instructions", label: "Instructions" },
                { id: "skills", label: "Skills" },
                { id: "knowledge", label: "Knowledge" },
                { id: "abilities", label: "What It Can Do" },
                { id: "history", label: "History" },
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
              <TabsContent value="abilities">
                <AgentAbilities
                  state={profile}
                  edition={studio.edition}
                  canManageServer={studio.canOpen}
                />
              </TabsContent>
              <TabsContent value="history">
                <HistoryTab agent={agent} />
              </TabsContent>
            </SettingsTabs>
          </>
        )}
      </div>

      <aside
        aria-label="Try It"
        className="flex h-[36rem] min-h-0 shrink-0 flex-col lg:sticky lg:top-0 lg:h-[calc(100svh-6rem)] lg:w-[26rem]"
      >
        <TryItPanel
          published={agent?.published ?? null}
          hasDraft={agent?.hasDraft ?? false}
          focus={focus}
          onFocus={setFocus}
        />
      </aside>
    </div>
  );
}

/** Says the draft is not in use yet, and publishes it or throws it away. */
function PublishBar({ agent }: { agent: LoadedAgent }) {
  const team = useActiveTeam();
  const publish = useMutation(api.teamAgent.publish);
  const discard = useMutation(api.teamAgent.discardDraft);
  const [writingNote, setWritingNote] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const next = (agent.published ?? 0) + 1;

  async function run(work: () => Promise<unknown>, done: string, failed: string) {
    setBusy(true);
    try {
      await work();
      toast.success(done);
      setWritingNote(false);
      setNote("");
    } catch (caught) {
      toast.error(errorMessage(caught, failed));
    } finally {
      setBusy(false);
    }
  }

  const checking = agent.skills.some((skill) => skill.checking);
  const stopped = agent.blocker ?? (checking ? "A skill is still being checked." : null);

  return (
    <div
      role="region"
      aria-label="Unpublished changes"
      className="bg-surface flex flex-col gap-3 rounded-xl px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-amber-500" />
        <p className="min-w-0 flex-1 basis-56 text-sm text-pretty">
          <span className="font-medium">Unpublished changes.</span>{" "}
          <span className="text-muted-foreground">
            {agent.published
              ? `The agent uses version ${agent.published} until you publish.`
              : "The agent uses Takewon's own setup until you publish."}
          </span>
        </p>
        {agent.canEdit && !writingNote && (
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                run(
                  () => discard({ organizationId: team.id }),
                  "Changes thrown away.",
                  "The changes could not be thrown away. Try again.",
                )
              }
            >
              Throw Away
            </Button>
            <Button disabled={busy || stopped !== null} onClick={() => setWritingNote(true)}>
              Publish
            </Button>
          </div>
        )}
      </div>
      {stopped && <p className="text-muted-foreground pl-6 text-sm">{stopped}</p>}
      {writingNote && (
        <form
          className="flex flex-wrap items-center gap-2 pl-6"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              () => publish({ organizationId: team.id, note: note.trim() || undefined }),
              `Published version ${next}. The agent uses it from the next message.`,
              "It could not be published. Try again.",
            );
          }}
        >
          <Input
            autoFocus
            aria-label="What changed"
            placeholder="What changed, in a few words (optional)"
            value={note}
            maxLength={200}
            onChange={(event) => setNote(event.target.value)}
            className="min-w-0 flex-1 basis-64"
          />
          <Button type="button" variant="ghost" onClick={() => setWritingNote(false)}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            Publish Version {next}
          </Button>
        </form>
      )}
    </div>
  );
}
