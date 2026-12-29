"use client";

import { api } from "@convex/_generated/api";
import { AGENT } from "@takewon/review-core";
import { useMutation } from "convex/react";
import { Bot, ExternalLink, History, Plug, X } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";

import { Face } from "@/components/review/person";
import { integrationsTabHref } from "@/components/settings/settings-pages";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { showAgent } from "@/lib/agent-open";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import { HistoryTab } from "./history-tab";
import { day, type LoadedAgent } from "./types";

/** Where the page's agent stands: which version it uses, and whether a draft waits. */
function standing(agent: LoadedAgent | undefined): string {
  if (!agent) return "Loading…";
  const inUse = agent.versions.find((version) => version.number === agent.published);
  const using = inUse
    ? `Version ${inUse.number} in use since ${day(inUse.at)}`
    : "Using takewon's own setup";
  return agent.hasDraft ? `${using} · Changes not published` : using;
}

/**
 * The top of the Agent page, as agent builders lay it out (GPT Builder, Relevance AI, v0):
 * the agent's mark and name, which version it uses, and on the right what can be done
 * with the draft (publish it or throw it away) and every version the team published.
 */
export function AgentHeader({
  agent,
  studioHref,
  versionsOpen,
  onVersions,
}: {
  agent: LoadedAgent | undefined;
  versionsOpen: boolean;
  onVersions: () => void;
  /** Where Open In Studio goes, when this person may open it here. */
  studioHref?: { href: string; newTab: boolean };
}) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-3 md:flex-nowrap">
      <Face id={AGENT.id} name="takewon" className="size-11 rounded-xl" />
      <div className="flex min-w-0 flex-1 basis-48 flex-col">
        <h1 className="text-2xl font-semibold tracking-tight">Agent</h1>
        <p className="text-muted-foreground text-sm text-pretty">{standing(agent)}</p>
      </div>
      <div className="-ml-3 flex w-full shrink-0 flex-wrap items-center gap-1 md:ml-0 md:w-auto">
        <Button variant="secondary" onClick={() => showAgent(true)}>
          <Bot />
          Open Chat
        </Button>
        <AiApps />
        {agent && <Versions open={versionsOpen} onToggle={onVersions} />}
        {studioHref && <Studio studioHref={studioHref} />}
        {agent?.hasDraft && <Draft agent={agent} />}
      </div>
    </header>
  );
}

/** The AI Apps page: Claude, ChatGPT, Codex, n8n and others use the team's automations by MCP. */
function AiApps() {
  return (
    <Button asChild variant="ghost">
      <Link href={integrationsTabHref("mcp")}>
        <Plug />
        Connect AI Apps
      </Link>
    </Button>
  );
}

/** Opens every published version in the column on the right, in place of Try It. */
function Versions({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <Button variant="ghost" aria-pressed={open} onClick={onToggle}>
      <History />
      Versions
    </Button>
  );
}

/**
 * Every published version, shown beside the settings where Try It sits, so nothing covers
 * the page. Any one can be put back into the draft.
 */
export function VersionsPanel({ agent, onClose }: { agent: LoadedAgent; onClose: () => void }) {
  return (
    <section
      aria-label="Versions"
      // On a phone the column sits under the settings: bring it into view when it opens.
      ref={(node) => node?.scrollIntoView?.({ block: "nearest", behavior: "smooth" })}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 px-4">
        <h2 className="font-medium">Versions</h2>
        <Button variant="ghost" size="icon" className="size-8" onClick={onClose}>
          <X />
          <span className="sr-only">Close Versions</span>
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-6">
        <p className="text-muted-foreground text-sm text-pretty">
          Every version your team published. Putting one back fills the draft with it; nothing
          changes for the agent until you publish.
        </p>
        <HistoryTab agent={agent} />
      </div>
    </section>
  );
}

function Studio({ studioHref }: { studioHref: { href: string; newTab: boolean } }) {
  return (
    <Button asChild variant="ghost">
      <a
        href={studioHref.href}
        // An app added to the Home Screen keeps its sign-in to itself: a new tab
        // would open in the browser, so there Studio opens in the app instead.
        target={studioHref.newTab ? "_blank" : undefined}
        rel="noopener"
      >
        Open In Studio
        <ExternalLink />
      </a>
    </Button>
  );
}

/** The draft's two ways out: publish it with a note, or throw it away. */
function Draft({ agent }: { agent: LoadedAgent }) {
  const team = useActiveTeam();
  const publish = useMutation(api.agent.teamAgent.publish);
  const discard = useMutation(api.agent.teamAgent.discardDraft);
  const [open, setOpen] = useState(false);
  const [throwing, setThrowing] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const next = (agent.published ?? 0) + 1;
  const checking = agent.skills.some((skill) => skill.checking);
  const stopped = agent.blocker ?? (checking ? "A skill is still being checked." : null);

  async function run(work: () => Promise<unknown>, done: string, failed: string) {
    setBusy(true);
    try {
      await work();
      toast.success(done);
      setOpen(false);
      setThrowing(false);
      setNote("");
    } catch (caught) {
      toast.error(errorMessage(caught, failed));
    } finally {
      setBusy(false);
    }
  }

  if (!agent.canEdit) return null;
  return (
    <Region>
      <Popover open={throwing} onOpenChange={setThrowing}>
        <PopoverTrigger asChild>
          <Button variant="ghost" disabled={busy}>
            Throw Away
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="flex w-80 flex-col gap-3">
          <p className="text-sm text-pretty">
            {agent.published
              ? `Every change since version ${agent.published} goes, and cannot be brought back.`
              : "Every change goes, and the agent keeps takewon's own setup. This cannot be undone."}
          </p>
          <Button
            variant="destructive"
            className="self-end"
            disabled={busy}
            onClick={() =>
              run(
                () => discard({ organizationId: team.id }),
                "Changes thrown away.",
                "The changes could not be thrown away. Try again.",
              )
            }
          >
            Throw Away Changes
          </Button>
        </PopoverContent>
      </Popover>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button disabled={busy || stopped !== null}>Publish</Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80">
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void run(
                () => publish({ organizationId: team.id, note: note.trim() || undefined }),
                `Published version ${next}. The agent uses it from the next message.`,
                "It could not be published. Try again.",
              );
            }}
          >
            <p className="text-sm text-pretty">
              Everyone on the team gets version {next} from their next message.
            </p>
            <Input
              autoFocus
              aria-label="What changed"
              placeholder="What changed, in a few words (optional)"
              value={note}
              maxLength={200}
              onChange={(event) => setNote(event.target.value)}
            />
            <Button type="submit" disabled={busy} className="self-end">
              Publish Version {next}
            </Button>
          </form>
        </PopoverContent>
      </Popover>
      {stopped && (
        <p className="text-muted-foreground w-full text-sm md:order-first md:w-auto">{stopped}</p>
      )}
    </Region>
  );
}

function Region({ children }: { children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label="Unpublished changes"
      className="flex flex-wrap items-center justify-end gap-1"
    >
      {children}
    </div>
  );
}
