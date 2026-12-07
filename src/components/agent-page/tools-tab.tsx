"use client";

import { api } from "@convex/_generated/api";
import { agentToolInfo, type ToolSetting } from "@takewon/automation-core";
import { useMutation, useQuery } from "convex/react";
import {
  AppWindow,
  BookOpen,
  FolderTree,
  Image as ImageIcon,
  Layers,
  ListChecks,
  Play,
  Power,
  Search,
  Users,
  Workflow,
} from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import type { AgentProfile, ProfileState } from "@/components/settings/agent-profile";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";

/** Where a self-hoster switches the agent's optional pieces on. */
export const AGENT_SERVER_DOCS =
  "https://github.com/hamchowderr/takewon/blob/main/docs/self-hosting.md#agent-server";

type Tool = {
  /** The tool's id in automation-core agent-tool-settings.ts. */
  id: string;
  icon: ReactNode;
  title: string;
  text: string;
  /** Whether this agent server has it. Tools every server has leave it out. */
  on?: (profile: AgentProfile) => boolean;
};

type Group = { title: string; tools: Tool[] };

const GROUPS: Group[] = [
  {
    title: "Automations",
    tools: [
      {
        id: "build",
        icon: <Workflow />,
        title: "Build And Change Automations",
        text: "New automations, follow-ons and chains",
      },
      {
        id: "try",
        icon: <Play />,
        title: "Try Automations On Your Files",
        text: "Runs one on an upload and fixes failed steps",
      },
      {
        id: "switch",
        icon: <Power />,
        title: "Switch Automations On Or Off",
        text: "Always asks, since they then run by themselves",
      },
    ],
  },
  {
    title: "Your Files",
    tools: [
      {
        id: "read",
        icon: <ListChecks />,
        title: "Read Your Team's Work",
        text: "Automations, runs, uploads and the library",
      },
      {
        id: "files",
        icon: <FolderTree />,
        title: "Make, Move And Rename Files",
        text: "Only the files you point it to",
      },
    ],
  },
  {
    title: "The Web",
    tools: [
      {
        id: "search",
        icon: <Search />,
        title: "Search The Web",
        text: "Looks things up and reads pages",
        on: (profile) => profile.webSearch,
      },
      {
        id: "browser",
        icon: <AppWindow />,
        title: "Use A Browser",
        text: "Opens pages and clicks through them",
        on: (profile) => profile.browser !== false,
      },
    ],
  },
  {
    title: "More",
    tools: [
      {
        id: "knowledge",
        icon: <BookOpen />,
        title: "Keep Your Team's Guide",
        text: "Pages on how your team and each client like things",
        on: (profile) => profile.knowledge,
      },
      {
        id: "helpers",
        icon: <Users />,
        title: "Hand Work To Helpers",
        text: "Gives part of a big job to a helper",
        on: (profile) => profile.helpers.length > 0,
      },
      {
        id: "pictures",
        icon: <ImageIcon />,
        title: "Make Pictures",
        text: "Such as a thumbnail idea",
        on: (profile) => profile.pictures,
      },
      {
        id: "threads",
        icon: <Layers />,
        title: "Work In The Background",
        text: "Hands a long job to its own thread",
        on: (profile) => profile.threads,
      },
    ],
  },
];

const SETTING_WORDS: Record<ToolSetting, { label: string; hint: string }> = {
  allow: { label: "Always Allow", hint: "Uses it without asking" },
  ask: { label: "Ask First", hint: "Shows a card in the chat and waits" },
  off: { label: "Off", hint: "Never uses it" },
};

function ToolRow({
  tool,
  profile,
  setting,
  canEdit,
  missing,
  canManageServer,
  onChange,
}: {
  tool: Tool;
  profile: AgentProfile;
  setting: ToolSetting;
  canEdit: boolean;
  /** This server does not have it (self-hosted only; a hosted team never sees it). */
  missing: boolean;
  canManageServer: boolean;
  onChange: (setting: ToolSetting) => void;
}) {
  const choices = agentToolInfo(tool.id)?.choices ?? [];
  const helpers =
    tool.id === "helpers" && profile.helpers.length > 0 ? `: ${profile.helpers.join(", ")}` : "";
  return (
    <li
      data-tool={tool.id}
      data-missing={missing || undefined}
      className="flex min-h-14 items-center gap-3 py-2"
    >
      <span
        aria-hidden="true"
        className={cn(
          "bg-muted flex size-8 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4",
          missing ? "text-muted-foreground/60" : "text-foreground",
        )}
      >
        {tool.icon}
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className={cn("text-sm font-medium", missing && "text-muted-foreground")}>
          {tool.title}
        </span>
        <span className="text-muted-foreground truncate text-sm">
          {tool.text}
          {missing ? "" : helpers}
        </span>
      </div>
      {missing ? (
        <span className="text-muted-foreground shrink-0 text-sm whitespace-nowrap">
          {canManageServer ? (
            <a
              href={AGENT_SERVER_DOCS}
              target="_blank"
              rel="noopener"
              className="underline-offset-4 hover:underline"
            >
              Not Set Up
            </a>
          ) : (
            "Not Set Up"
          )}
        </span>
      ) : canEdit ? (
        <Select value={setting} onValueChange={(value) => onChange(value as ToolSetting)}>
          <SelectTrigger
            size="sm"
            aria-label={tool.title}
            className="w-36 shrink-0 border-transparent bg-muted shadow-none dark:bg-muted"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end" className="w-64">
            {choices.map((choice) => (
              <SelectItem key={choice} value={choice} description={SETTING_WORDS[choice].hint}>
                {SETTING_WORDS[choice].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <span className="text-muted-foreground shrink-0 text-sm whitespace-nowrap">
          {SETTING_WORDS[setting].label}
        </span>
      )}
    </li>
  );
}

/**
 * The Agent page's Tools tab: every tool the agent has, grouped, each set to Always Allow,
 * Ask First or Off for the whole team (convex/agentTools.ts). A change applies from the
 * next message, without publishing. Owners and admins change them; everyone else sees
 * them. Which tools there are is read from the agent server itself: a hosted team only
 * sees what it has, and a self-hosted copy lists the rest as Not Set Up.
 */
export function ToolsTab({
  state,
  edition,
  canManageServer,
}: {
  state: ProfileState;
  edition: "hosted" | "self-hosted";
  /** A self-hosted owner or admin: they run the server, so they get the setup link. */
  canManageServer: boolean;
}) {
  const team = useActiveTeam();
  const tools = useQuery(api.agentTools.get, { organizationId: team.id });
  const set = useMutation(api.agentTools.set);

  if (state.status === "loading" || !tools) {
    return (
      <div className="flex flex-col gap-4" aria-label="Loading the agent's tools">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex items-center gap-3">
            <Skeleton className="size-8 rounded-lg" />
            <Skeleton className="h-4 w-64" />
          </div>
        ))}
      </div>
    );
  }
  if (state.status === "unreachable") {
    return (
      <p className="text-muted-foreground text-sm">
        The agent could not be reached just now, so its tools cannot be shown. Try again in a
        minute.
      </p>
    );
  }

  const profile = state.profile;
  const selfHosted = edition === "self-hosted";

  async function change(tool: Tool, setting: ToolSetting) {
    try {
      await set({ organizationId: team.id, tool: tool.id, setting });
      toast.success(`${tool.title}: ${SETTING_WORDS[setting].label}`);
    } catch (caught) {
      toast.error(errorMessage(caught, "That setting could not be saved."));
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <p className="text-muted-foreground text-sm text-pretty">
        {tools.canEdit
          ? `What the agent may do for everyone on ${team.name}. Changes apply from the next message.`
          : `What the agent may do for everyone on ${team.name}. Owners and admins change these.`}
      </p>

      {GROUPS.map((group) => {
        const shown = group.tools.filter((tool) => selfHosted || !tool.on || tool.on(profile));
        if (shown.length === 0) return null;
        return (
          <section key={group.title} aria-label={group.title} className="flex flex-col">
            <h2 className="text-muted-foreground text-sm font-medium">{group.title}</h2>
            <ul aria-label={group.title} className="flex flex-col">
              {shown.map((tool) => (
                <ToolRow
                  key={tool.id}
                  tool={tool}
                  profile={profile}
                  setting={(tools.settings[tool.id] ?? "ask") as ToolSetting}
                  canEdit={tools.canEdit}
                  missing={Boolean(tool.on && !tool.on(profile))}
                  canManageServer={canManageServer}
                  onChange={(setting) => void change(tool, setting)}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
