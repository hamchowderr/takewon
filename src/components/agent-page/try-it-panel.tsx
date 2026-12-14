"use client";

import { AGENT } from "@takewon/review-core";
import { BookOpen, CircleHelp, Scissors, Workflow } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { AgentStarters, type Starter } from "@/components/agent/agent-starters";
import { APPROVAL_VIEWS } from "@/components/agent/approval-views";
import { stepLine } from "@/components/agent/step-line";
import { errorWords } from "@/components/agent/tool-words";
import { Face } from "@/components/review/person";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { useChatFileProps } from "@/components/agent/chat-files";

// The chat brings its own markdown, code, diagram and maths drawing (about 400 KB), which
// no other page needs. Loading it here, rather than with the page, keeps it out of the
// Agent page's code that the menu fetches ahead from every other page.
const ChatPanel = dynamic(
  () => import("@/components/chat-panel/chat-panel").then((chat) => chat.ChatPanel),
  {
    ssr: false,
    loading: () => <Skeleton data-chat-loading className="m-3 flex-1 rounded-xl" />,
  },
);

/**
 * What the panel is for: trying the agent, asking Takewon to make a skill, or to change
 * one. All three chat with the same try Session, which makes nothing but the draft.
 */
export type TryFocus = { kind: "try" } | { kind: "make" } | { kind: "change"; skill: string };

type Version = "draft" | "published";

/** What to try first: what the team would ask, and a nudge to use one of its own skills. */
export function tryStarters(skills: readonly string[]): Starter[] {
  const own = skills.slice(0, 2).map((name) => ({
    icon: BookOpen,
    label: `Use ${name}`,
    prompt: `Show me how you would use your ${name} skill on my newest upload.`,
  }));
  return [
    {
      icon: Scissors,
      label: "Make clips from my newest upload",
      prompt: "Make short clips with captions from my newest upload.",
    },
    ...own,
    {
      icon: Workflow,
      label: "Build an automation for new recordings",
      prompt: "Build an automation that runs on every new recording I upload.",
    },
    {
      icon: CircleHelp,
      label: "What do you know about our team?",
      prompt: "What do you know about our team and how we like our videos?",
    },
  ];
}

/**
 * The Agent page's Try It panel: a chat with the draft, or the version in use, that
 * makes nothing outside the chat (packages/agent lib/try-it.ts). It starts afresh each
 * time and keeps no history, so a try never sits among the person's real chats.
 */
export function TryItPanel({
  published,
  hasDraft,
  skills = [],
  focus,
  onFocus,
}: {
  published: number | null;
  hasDraft: boolean;
  /** The team's own skills, offered as things to try. */
  skills?: readonly string[];
  focus: TryFocus;
  onFocus: (focus: TryFocus) => void;
}) {
  const router = useRouter();
  const [version, setVersion] = useState<Version>("draft");
  const root = useRef<HTMLDivElement>(null);
  // Only the draft can change, so making or changing a skill always talks to it.
  const trying: Version = focus.kind === "try" && published ? version : "draft";
  const sent = trying === "draft" ? "draft" : (published ?? "draft");

  // Asked to make or change a skill: the composer is where to type it.
  useEffect(() => {
    if (focus.kind === "try") return;
    root.current?.querySelector("textarea")?.focus();
  }, [focus]);

  const editing = focus.kind !== "try";
  const chatFiles = useChatFileProps();
  const heading =
    focus.kind === "make"
      ? "Make a skill"
      : focus.kind === "change"
        ? `Change ${focus.skill}`
        : sent === "draft"
          ? published
            ? hasDraft
              ? "Try your changes"
              : `Try version ${published}`
            : "Try your agent"
          : `Try version ${sent}`;
  const line =
    focus.kind === "make"
      ? "Tell takewon how your team does something. It makes a skill of it in the draft, checked before anyone can publish it."
      : focus.kind === "change"
        ? `Tell takewon what to change in ${focus.skill}. It updates the draft and the check runs again.`
        : "It answers with these instructions and skills, before anyone else gets them. Nothing it would build is made here.";

  return (
    <div ref={root} data-try-panel className="flex h-full min-h-0 flex-col">
      <ChatPanel
        {...chatFiles}
        // A new chat for each version, so a reply never mixes two of them.
        key={String(sent)}
        title={<span className="text-base">{editing ? "takewon" : "Try It"}</span>}
        className="bg-transparent [--chat-panel-header-height:3.5rem] [&>header]:px-4"
        history={false}
        plan={false}
        extra={() => ({ try: sent })}
        empty={(send) => (
          <div className="flex flex-col gap-6 px-5 pt-4 pb-6">
            <div className="flex flex-col gap-3">
              <Face id={AGENT.id} name="takewon" className="size-9 rounded-lg" />
              <div className="flex flex-col gap-1">
                <h2 className="text-lg font-semibold tracking-tight">{heading}</h2>
                <p className="text-muted-foreground text-sm text-pretty">{line}</p>
              </div>
            </div>
            {!editing && <AgentStarters starters={tryStarters(skills)} onPick={send} />}
          </div>
        )}
        placeholder={
          focus.kind === "make"
            ? "Tell takewon what skill to make…"
            : focus.kind === "change"
              ? "Tell takewon what to change…"
              : "Ask something to try it…"
        }
        approvalViews={APPROVAL_VIEWS}
        describeStep={stepLine}
        errorWords={errorWords}
        onNavigate={(href) => router.push(href)}
        actions={
          published && hasDraft && focus.kind === "try" ? (
            <Segmented<Version>
              aria-label="Which to try"
              value={version}
              onValueChange={setVersion}
              className="h-8 w-auto"
              options={[
                { value: "draft", label: "Draft" },
                { value: "published", label: `Version ${published}` },
              ]}
            />
          ) : editing ? (
            <Button variant="ghost" size="sm" onClick={() => onFocus({ kind: "try" })}>
              Try It
            </Button>
          ) : null
        }
      />
    </div>
  );
}
