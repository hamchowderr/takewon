"use client";

import {
  AppWindow,
  BookOpen,
  Ban,
  Check,
  FolderTree,
  Hand,
  Image as ImageIcon,
  Layers,
  ListChecks,
  Play,
  Search,
  Users,
  Workflow,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";

import type { AgentProfile, ProfileState } from "./agent-profile";
import { SettingsSection } from "./settings-shell";

type Ability = {
  id: string;
  icon: ReactNode;
  title: string;
  text: string;
  /** Whether this server has it. Always-on abilities leave it out. */
  on?: (profile: AgentProfile) => boolean;
  /** For a self-hosted owner: what switches it on, when it is off. */
  switchOn?: string;
};

const ABILITIES: Ability[] = [
  {
    id: "build",
    icon: <Workflow />,
    title: "Build And Change Automations",
    text: "Makes new automations and changes yours: steps, triggers, follow-ons and chains.",
  },
  {
    id: "try",
    icon: <Play />,
    title: "Try Them On Your Files",
    text: "Runs an automation on one of your uploads, checks every step and fixes what failed.",
  },
  {
    id: "read",
    icon: <ListChecks />,
    title: "Read What Your Team Has",
    text: "Your automations, runs, uploads, library, folders and storyboards, for the team you have open.",
  },
  {
    id: "files",
    icon: <FolderTree />,
    title: "Tidy Your Files",
    text: "Makes folders, and moves or renames the files you point it to.",
  },
  {
    id: "knowledge",
    icon: <BookOpen />,
    title: "Keep Your Team's Guide",
    text: "Reads the Takewon guide, and keeps pages on how your team and each client like things when you tell it.",
    on: (profile) => profile.knowledge,
    switchOn: "TOOL_KNOWLEDGE=true",
  },
  {
    id: "search",
    icon: <Search />,
    title: "Search The Web",
    text: "Looks things up and reads pages, such as a platform's latest video sizes.",
    on: (profile) => profile.webSearch,
    switchOn: "FIRECRAWL_API_KEY",
  },
  {
    id: "browser",
    icon: <AppWindow />,
    title: "Use A Browser",
    text: "Opens web pages and clicks through them, showing you each step.",
    on: (profile) => profile.browser !== false,
    switchOn: "WORKSPACE_BROWSER=true",
  },
  {
    id: "helpers",
    icon: <Users />,
    title: "Hand Work To Helpers",
    text: "Gives part of a big job to a helper that does only that.",
    on: (profile) => profile.helpers.length > 0,
    switchOn: "SUBAGENT_WRITER=true",
  },
  {
    id: "pictures",
    icon: <ImageIcon />,
    title: "Make Pictures",
    text: "Makes a picture when you ask for one, such as a thumbnail idea.",
    on: (profile) => profile.pictures,
    switchOn: "TOOL_GENERATE_IMAGE=true",
  },
  {
    id: "threads",
    icon: <Layers />,
    title: "Work In The Background",
    text: "Hands a long job to a thread of its own while you keep chatting.",
    on: (profile) => profile.threads,
    switchOn: "WORK_THREADS=true",
  },
];

/** What it shows a card for first: every one of these waits for a person. */
const ASKS_FIRST = [
  "Making a new automation or changing one",
  "Switching an automation or a whole chain on or off",
  "Setting up a follow-on or a chain",
  "Making folders, and moving or renaming files",
  "Clicking or typing on a web page",
];

/** What it has no way to do at all: there is no tool for any of these. */
const NEVER = [
  "Post to social media, or send your files anywhere you did not set up",
  "Delete your files or a whole automation",
  "Switch an automation on unless someone asks",
  "Change your Settings, brand, members or billing",
  "See another team's files, chats or notes",
];

function Tile({ children, quiet = false }: { children: ReactNode; quiet?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={
        quiet
          ? "bg-muted text-muted-foreground/60 flex size-9 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4"
          : "bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4"
      }
    >
      {children}
    </span>
  );
}

function AbilityRow({ ability, profile }: { ability: Ability; profile: AgentProfile }) {
  const helpers =
    ability.id === "helpers" && profile.helpers.length > 0
      ? ` Here: ${profile.helpers.join(", ")}.`
      : "";
  return (
    <li className="flex items-start gap-3">
      <Tile>{ability.icon}</Tile>
      <div className="flex min-w-0 flex-col gap-0.5 pt-0.5">
        <span className="text-sm font-medium">{ability.title}</span>
        <span className="text-muted-foreground text-sm text-pretty">
          {ability.text}
          {helpers}
        </span>
      </div>
    </li>
  );
}

function PlainList({ icon, items, label }: { icon: ReactNode; items: string[]; label: string }) {
  return (
    <ul aria-label={label} className="flex flex-col gap-2.5">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-2.5 text-sm">
          <span aria-hidden="true" className="text-muted-foreground mt-0.5 [&_svg]:size-4">
            {icon}
          </span>
          <span className="text-pretty">{item}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Settings → Agent → What It Can Do: what the agent can do for the team, what it asks
 * first, what it can't do, and who decides each part. Read from the agent server itself,
 * so a piece switched off there is never promised here.
 */
export function AgentAbilities({
  state,
  edition,
  canManageServer,
}: {
  state: ProfileState;
  edition: "hosted" | "self-hosted";
  /** A self-hosted owner or admin: they run the server, so they are told how to switch more on. */
  canManageServer: boolean;
}) {
  return (
    <div className="flex flex-col gap-12">
      <SettingsSection
        title="It Can"
        description="Everything here works in any chat with the agent, in the app or in your chat apps."
      >
        {state.status === "loading" ? (
          <div className="flex flex-col gap-4" aria-label="Loading what the agent can do">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex items-center gap-3">
                <Skeleton className="size-9 rounded-lg" />
                <Skeleton className="h-4 w-64" />
              </div>
            ))}
          </div>
        ) : state.status === "unreachable" ? (
          <p className="text-muted-foreground text-sm">
            The agent could not be reached just now, so this list cannot be shown. Try again in a
            minute.
          </p>
        ) : (
          <Abilities
            profile={state.profile}
            showOff={edition === "self-hosted" && canManageServer}
          />
        )}
      </SettingsSection>

      <SettingsSection
        title="It Asks You First"
        description="These wait for someone on your team to approve a card in the chat. Choose Always Allow on a card and it stops asking for that kind of change."
      >
        <PlainList icon={<Hand />} items={ASKS_FIRST} label="It asks you first" />
      </SettingsSection>

      <SettingsSection
        title="It Can't"
        description="It has no way to do these, whatever it is asked."
      >
        <PlainList icon={<Ban />} items={NEVER} label="It can't" />
      </SettingsSection>

      <SettingsSection title="Who Decides What">
        <div className="grid gap-6 sm:grid-cols-2">
          <div className="bg-surface flex flex-col gap-2 rounded-xl p-4">
            <span className="text-sm font-medium">Your Team</span>
            <PlainList
              icon={<Check />}
              label="Your team decides"
              items={[
                "The model it runs on",
                "Its instructions and skills, with every version kept",
                "Default platforms for clips",
                "Your own Anthropic key",
                "Pages it keeps for your team and clients",
              ]}
            />
            <Link href="/settings/agent" className="text-primary mt-1 text-sm font-medium">
              Change these in Setup
            </Link>
          </div>
          <div className="bg-surface flex flex-col gap-2 rounded-xl p-4">
            <span className="text-sm font-medium">
              {edition === "hosted" ? "Takewon" : "Whoever Runs This Copy"}
            </span>
            <PlainList
              icon={<Check />}
              label={edition === "hosted" ? "Takewon decides" : "Whoever runs this copy decides"}
              items={["How it is told to work", "Which tools it has", "What it asks before doing"]}
            />
            <span className="text-muted-foreground mt-1 text-sm text-pretty">
              {edition === "hosted"
                ? "The same for every team, so it works the same way everywhere."
                : "Changed in Mastra Studio, for every team on this copy."}
            </span>
          </div>
        </div>
      </SettingsSection>
    </div>
  );
}

function Abilities({ profile, showOff }: { profile: AgentProfile; showOff: boolean }) {
  const on = ABILITIES.filter((ability) => !ability.on || ability.on(profile));
  const off = ABILITIES.filter((ability) => ability.on && !ability.on(profile));
  return (
    <div className="flex flex-col gap-8">
      <ul aria-label="It can" className="flex flex-col gap-4">
        {on.map((ability) => (
          <AbilityRow key={ability.id} ability={ability} profile={profile} />
        ))}
      </ul>
      {showOff && off.length > 0 && (
        <div className="flex flex-col gap-3">
          <span className="text-muted-foreground text-sm">
            Off on your agent server. Set these on it and restart to switch them on:
          </span>
          <ul aria-label="Off on your agent server" className="flex flex-col gap-3">
            {off.map((ability) => (
              <li key={ability.id} className="flex items-center gap-3">
                <Tile quiet>{ability.icon}</Tile>
                <span className="text-muted-foreground text-sm">{ability.title}</span>
                <code className="bg-muted ml-auto rounded px-1.5 py-0.5 font-mono text-xs">
                  {ability.switchOn}
                </code>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
