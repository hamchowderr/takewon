"use client";

import { MessageCircle } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { APPROVAL_VIEWS } from "@/components/agent/approval-views";
import { ToolRow } from "@/components/agent/tool-row";
import { errorWords } from "@/components/agent/tool-words";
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

/**
 * The Agent page's Try It panel: a chat with the draft, or the version in use, that
 * makes nothing outside the chat (packages/agent lib/try-it.ts). It starts afresh each
 * time and keeps no history, so a try never sits among the person's real chats.
 */
export function TryItPanel({
  published,
  hasDraft,
  focus,
  onFocus,
}: {
  published: number | null;
  hasDraft: boolean;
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
  return (
    <div ref={root} data-try-panel className="bg-surface flex h-full min-h-0 flex-col rounded-2xl">
      <ChatPanel
        {...chatFiles}
        // A new chat for each version, so a reply never mixes two of them.
        key={String(sent)}
        title={
          <span className="flex items-center gap-2 text-base">
            <MessageCircle className="size-4" aria-hidden="true" />
            {editing ? "takewon" : "Try It"}
          </span>
        }
        className="rounded-2xl bg-transparent [--chat-panel-header-height:3.5rem]"
        history={false}
        plan={false}
        extra={() => ({ try: sent })}
        intro={
          editing
            ? focus.kind === "make"
              ? "Tell takewon how your team does something. It makes a skill of it in the draft, checked before anyone can publish it."
              : `Tell takewon what to change in ${focus.skill}. It updates the draft and the check runs again.`
            : "Chat with your changes before anyone else gets them. Nothing it would build is made here."
        }
        greeting={{
          title: editing ? "What should it know?" : "Try your agent",
          description: editing
            ? undefined
            : "Ask what you would ask takewon. It answers with these instructions and skills.",
        }}
        placeholder={
          focus.kind === "make"
            ? "Tell takewon what skill to make…"
            : focus.kind === "change"
              ? "Tell takewon what to change…"
              : "Ask something to try it…"
        }
        approvalViews={APPROVAL_VIEWS}
        renderTool={(call, result) => <ToolRow call={call} result={result} />}
        errorWords={errorWords}
        onNavigate={(href) => router.push(href)}
        actions={
          published && hasDraft && focus.kind === "try" ? (
            <Segmented<Version>
              aria-label="Which to try"
              value={version}
              onValueChange={setVersion}
              className="w-auto"
              options={[
                { value: "draft", label: "Draft" },
                { value: "published", label: `Version ${published}` },
              ]}
            />
          ) : editing ? (
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground px-2 text-sm"
              onClick={() => onFocus({ kind: "try" })}
            >
              Try It
            </button>
          ) : null
        }
      />
    </div>
  );
}
