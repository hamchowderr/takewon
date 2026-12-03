"use client";

import {
  AppWindow,
  BookOpen,
  FolderTree,
  Image as ImageIcon,
  Layers,
  ListChecks,
  Play,
  Search,
  Users,
  Workflow,
} from "lucide-react";
import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import type { AgentProfile, ProfileState } from "./agent-profile";

/** Where a self-hoster switches the agent's optional pieces on. */
export const AGENT_SERVER_DOCS =
  "https://github.com/hamchowderr/takewon/blob/main/docs/self-hosting.md#agent-server";

/**
 * Whether the agent stops for a person first. Read from the agent server's approval rules
 * (packages/agent/src/mastra/lib/tool-categories.ts): a tool that is not auto-allowed
 * shows a card in the chat and waits.
 */
type Approval = "asks" | "own";

type Ability = {
  id: string;
  icon: ReactNode;
  title: string;
  text: string;
  approval: Approval;
  /** Whether this server has it. Always-on abilities leave it out. */
  on?: (profile: AgentProfile) => boolean;
};

type Group = { title: string; abilities: Ability[] };

const GROUPS: Group[] = [
  {
    title: "Automations",
    abilities: [
      {
        id: "build",
        icon: <Workflow />,
        title: "Build And Change Automations",
        text: "Makes new automations and changes yours, including follow-ons, chains and switching them on or off.",
        approval: "asks",
      },
      {
        id: "try",
        icon: <Play />,
        title: "Try Them On Your Files",
        text: "Runs an automation on one of your uploads, checks every step and fixes what failed.",
        approval: "asks",
      },
    ],
  },
  {
    title: "Your Files",
    abilities: [
      {
        id: "read",
        icon: <ListChecks />,
        title: "Read What Your Team Has",
        text: "Automations, runs, uploads, the library, folders and storyboards of the team you have open.",
        approval: "own",
      },
      {
        id: "files",
        icon: <FolderTree />,
        title: "Tidy Your Files",
        text: "Makes folders, and moves or renames the files you point it to.",
        approval: "asks",
      },
    ],
  },
  {
    title: "The Web",
    abilities: [
      {
        id: "search",
        icon: <Search />,
        title: "Search The Web",
        text: "Looks things up and reads pages, such as a platform's latest video sizes.",
        approval: "own",
        on: (profile) => profile.webSearch,
      },
      {
        id: "browser",
        icon: <AppWindow />,
        title: "Use A Browser",
        text: "Opens web pages and clicks through them, showing you each step.",
        approval: "asks",
        on: (profile) => profile.browser !== false,
      },
    ],
  },
  {
    title: "More Help",
    abilities: [
      {
        id: "knowledge",
        icon: <BookOpen />,
        title: "Keep Your Team's Guide",
        text: "Reads the Takewon guide, and keeps pages on how your team and each client like things.",
        approval: "asks",
        on: (profile) => profile.knowledge,
      },
      {
        id: "helpers",
        icon: <Users />,
        title: "Hand Work To Helpers",
        text: "Gives part of a big job to a helper that does only that.",
        approval: "asks",
        on: (profile) => profile.helpers.length > 0,
      },
      {
        id: "pictures",
        icon: <ImageIcon />,
        title: "Make Pictures",
        text: "Makes a picture when you ask for one, such as a thumbnail idea.",
        approval: "asks",
        on: (profile) => profile.pictures,
      },
      {
        id: "threads",
        icon: <Layers />,
        title: "Work In The Background",
        text: "Hands a long job to a thread of its own while you keep chatting.",
        approval: "own",
        on: (profile) => profile.threads,
      },
    ],
  },
];

const APPROVAL_WORDS: Record<Approval, string> = {
  asks: "Asks First",
  own: "On Its Own",
};

function AbilityRow({
  ability,
  profile,
  off,
}: {
  ability: Ability;
  profile: AgentProfile;
  off: boolean;
}) {
  const helpers =
    ability.id === "helpers" && profile.helpers.length > 0
      ? ` Here: ${profile.helpers.join(", ")}.`
      : "";
  return (
    <li
      data-ability={ability.id}
      data-off={off || undefined}
      className="flex items-start gap-3 py-3"
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4",
          off ? "bg-muted text-muted-foreground/60" : "bg-muted text-foreground",
        )}
      >
        {ability.icon}
      </span>
      <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
        <span className={cn("text-sm font-medium", off && "text-muted-foreground")}>
          {ability.title}
        </span>
        <span className="text-muted-foreground text-sm text-pretty">
          {ability.text}
          {off ? "" : helpers}
        </span>
      </div>
      <span
        className={cn(
          "shrink-0 pt-0.5 text-right text-sm whitespace-nowrap",
          off || ability.approval === "own" ? "text-muted-foreground" : "font-medium",
        )}
      >
        {off ? "Off" : APPROVAL_WORDS[ability.approval]}
      </span>
    </li>
  );
}

/**
 * The Agent page's What It Can Do tab: one grouped list of what the agent does, each row
 * saying whether it asks someone on the team first or does it on its own. Read from the
 * agent server itself, so a piece switched off there is never promised. On a self-hosted
 * copy the switched-off pieces stay in the list as Off, with one line on where they are
 * turned on; a hosted team only ever sees what it has.
 */
export function AgentAbilities({
  state,
  edition,
  canManageServer,
}: {
  state: ProfileState;
  edition: "hosted" | "self-hosted";
  /** A self-hosted owner or admin: they run the server, so they get the setup link. */
  canManageServer: boolean;
}) {
  if (state.status === "loading") {
    return (
      <div className="flex flex-col gap-4" aria-label="Loading what the agent can do">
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
        The agent could not be reached just now, so this list cannot be shown. Try again in a
        minute.
      </p>
    );
  }

  const profile = state.profile;
  const selfHosted = edition === "self-hosted";
  const anyOff = GROUPS.some((group) =>
    group.abilities.some((ability) => ability.on && !ability.on(profile)),
  );

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <p className="text-muted-foreground text-sm text-pretty">
        Asks First means it shows a card in the chat and waits for someone on your team. Choose
        Always Allow on a card and it stops asking for that kind of change until the chat ends.
      </p>

      {GROUPS.map((group) => {
        const shown = group.abilities.filter(
          (ability) => selfHosted || !ability.on || ability.on(profile),
        );
        if (shown.length === 0) return null;
        return (
          <section key={group.title} aria-label={group.title} className="flex flex-col gap-1">
            <h2 className="text-muted-foreground text-sm font-medium">{group.title}</h2>
            <ul aria-label={group.title} className="flex flex-col">
              {shown.map((ability) => (
                <AbilityRow
                  key={ability.id}
                  ability={ability}
                  profile={profile}
                  off={Boolean(ability.on && !ability.on(profile))}
                />
              ))}
            </ul>
          </section>
        );
      })}

      {selfHosted && anyOff && (
        <p className="text-muted-foreground text-sm text-pretty">
          {canManageServer ? (
            <>
              What is Off is switched on in your agent server&apos;s settings.{" "}
              <a
                href={AGENT_SERVER_DOCS}
                target="_blank"
                rel="noopener"
                className="text-foreground font-medium underline-offset-4 hover:underline"
              >
                See how
              </a>
            </>
          ) : (
            "What is Off can be switched on by whoever runs Takewon for your team."
          )}
        </p>
      )}
    </div>
  );
}
