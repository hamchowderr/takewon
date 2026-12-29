"use client";

import { HistoryIcon, SquarePenIcon } from "lucide-react";
import type { FileUIPart } from "ai";
import type { ComponentProps, ReactNode } from "react";
import { Conversation, ConversationContent } from "@/components/ai-elements/conversation";
import { Message, MessageContent } from "@/components/ai-elements/message";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Suggestion } from "@/components/ai-elements/suggestion";
import type { ApprovalViews } from "@/components/chat/approval-view";
import { ChatLinkProvider } from "@/components/chat/chat-markdown";
import { Composer, type ComposerSubmit } from "@/components/chat/composer";
import { PlanModeToggle, usePlanMode } from "@/components/chat/plan-mode";
import { AskUserPrompt } from "@/components/chat/tool-views";
import { ApprovalCards, partKey, TranscriptPart } from "@/components/chat/transcript";
import {
  type StepCall,
  type StepLine,
  type StepResult,
  TurnSteps,
  transcriptBlocks,
} from "@/components/agent/turn-steps";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { collectToolResults } from "@/lib/agent-controller/events";
import {
  type AgentControllerToolEnd,
  useAgentControllerChat,
} from "@/lib/agent-controller/use-agent-controller-chat";
import { useThreads } from "@/lib/agent-controller/use-threads";
import { cn } from "@/lib/utils";

import { forgetLastChat, useReopenLastChat } from "./last-chat";

export type ChatPanelSuggestion = { label: string; prompt: string };

export type ChatPanelProps = {
  /** The header title. */
  title?: ReactNode;
  /** The empty state's heading and the line under it. */
  greeting?: { title: ReactNode; description?: ReactNode };
  /** Empty-state prompts: a short label and the prompt it sends. */
  suggestions?: ChatPanelSuggestion[];
  /** The composer's placeholder. */
  placeholder?: string;
  /** Host buttons at the right of the header (full screen, close, …). */
  actions?: ReactNode;
  /**
   * Classes for the panel's root, e.g. its background. The panel inherits the host's
   * theme tokens (`bg-background`, `border`, fonts, radius); the header's height follows
   * the `--chat-panel-header-height` CSS variable.
   */
  className?: string;
  /** Called when the agent finishes a tool call (e.g. refresh the host page after a write). */
  onToolEnd?: (tool: AgentControllerToolEnd) => void;
  /**
   * Show the composer's Plan toggle (default true): the next turn runs in Plan mode, the
   * agent submits a plan, and approving it switches back to Chat. Hide it for an agent
   * without a Plan mode.
   */
  plan?: boolean;
  /**
   * Called when a link in a reply to one of the app's own pages is followed: the page
   * changes in place, and a host showing the panel in a sheet or dialog closes it here.
   * Links to other sites open in a new tab.
   */
  onNavigate?: (href: string) => void;
  /**
   * What approval cards say, per tool name (components/chat/approval-view.tsx). Tools
   * without one get their name in words and their arguments as fields.
   */
  approvalViews?: ApprovalViews;
  /**
   * Takewon: the plain words for a thing the agent did. With it, each run of tool calls
   * between the agent's words shows as one folding list of steps (TurnSteps) in place of
   * the raw input and output.
   */
  describeStep?: (call: StepCall, result: StepResult | undefined) => StepLine;
  /** Takewon: the words shown when a turn fails, in place of the raw error. */
  errorWords?: (error: string) => string;
  /**
   * Takewon: fields sent with every turn, answer, approval and stop (the Agent page's Try
   * It panel sends the version it tries).
   */
  extra?: () => Record<string, unknown> | undefined;
  /**
   * Takewon: show the chat history menu and reopen the last chat (default true). A chat
   * that starts afresh each time, such as Try It, turns it off.
   */
  history?: boolean;
  /** Takewon: a line under the header, shown above the conversation. */
  intro?: ReactNode;
  /** Takewon: classes for the composer's wrapper, e.g. its background. */
  composerClassName?: string;
  /**
   * Takewon: stores the attached files before a turn is sent and hands back what the turn
   * carries instead (links to the team's bucket). Null keeps the message in the box.
   */
  storeFiles?: (files: FileUIPart[]) => Promise<FileUIPart[] | null>;
  /** Takewon: what the attach button takes (goes with `storeFiles`). */
  attach?: ComponentProps<typeof Composer>["attach"];
  /**
   * Takewon: the host's own empty state in place of the greeting and suggestions. It is
   * handed `send`, which sends a prompt as the person's first message.
   */
  empty?: (send: (text: string) => void) => ReactNode;
};

/**
 * A THIRD skin over the same Agent Controller engine: a side panel, the shape of a
 * browser's assistant side panel. A header (title, conversation history, new chat,
 * and the host's own buttons), the conversation — or a greeting and suggestions when
 * it is empty — and a rounded composer card at the bottom.
 *
 * Same session and threads as the full `chat` shell: open a conversation here and it
 * is in the full shell's sidebar, and the other way round. Approvals, `ask_user` and
 * submitted plans render through the shared transcript pieces, so the agent never
 * parks with no way to continue. No model picker: every turn runs on the server's
 * CHAT_MODEL.
 *
 *   <ChatPanel title="Assistant" suggestions={[…]} actions={<CloseButton />} />
 */
export function ChatPanel({
  title = "Chat",
  greeting = { title: "How can I help you today?" },
  suggestions = [],
  placeholder = "How can I help you today?",
  actions,
  className,
  onToolEnd,
  plan = true,
  onNavigate,
  approvalViews,
  describeStep,
  errorWords,
  extra,
  history = true,
  intro,
  composerClassName,
  storeFiles,
  attach,
  empty: emptyState,
}: ChatPanelProps) {
  const controller = useAgentControllerChat({ onToolEnd, extra });
  const { transcript, status, sendMessage, answerQuestion, pendingSuspension } = controller;
  const { threads } = useThreads({ refreshSignal: controller.refreshSignal });
  // Archived chats stay out of the menu, as they do in the full shell's sidebar.
  const recent = history ? threads.filter((t) => !t.archived) : [];
  useReopenLastChat(controller, recent, history);
  const busy = status === "streaming";
  // Nothing to show yet. A parked approval or question is something to show, even with
  // no messages, so it is never hidden behind the greeting.
  const empty =
    transcript.messages.length === 0 &&
    !busy &&
    !transcript.pendingApproval &&
    !pendingSuspension &&
    !transcript.pendingPlan;
  // A tool's result can land in a later message than its call (a resumed submit_plan or
  // ask_user), so results are paired with calls across the whole transcript.
  const resultsById = collectToolResults(transcript.messages) as Map<
    string,
    { result?: unknown; isError?: boolean }
  >;

  // The shared composer hands over the text and any attached files (images, PDFs …).
  // The Plan toggle: a turn names its mode only while the toggle is shown.
  const planMode = usePlanMode(controller.activeMode);
  const mode = plan ? planMode.mode : undefined;
  const handleSend = async ({ text, files }: ComposerSubmit) => {
    const sent = files?.length && storeFiles ? await storeFiles(files) : files;
    if (sent === null) return false;
    return sendMessage(text, {
      mode,
      files: sent?.map((f) => ({ url: f.url, mediaType: f.mediaType, filename: f.filename })),
    });
  };
  const send = (text: string) => {
    if (text.trim() && !busy) void sendMessage(text.trim(), { mode });
  };

  return (
    <ChatLinkProvider onNavigate={onNavigate}>
      <div className={cn("flex h-full min-h-0 flex-col bg-background", className)}>
        {/* Height from --chat-panel-header-height (default 3rem): a host sets it to its own
          header height so the two headers' bottom borders run on one line. */}
        <header className="flex h-[var(--chat-panel-header-height,3rem)] shrink-0 items-center gap-1 px-3">
          <div className="min-w-0 flex-1 truncate font-medium text-sm">{title}</div>
          {history && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="size-8" aria-label="Chat history">
                  <HistoryIcon className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-80 w-72 overflow-y-auto">
                <DropdownMenuLabel>Recent chats</DropdownMenuLabel>
                {recent.length === 0 ? (
                  <p className="px-2 py-1.5 text-muted-foreground text-sm">No chats yet.</p>
                ) : (
                  recent.map((t) => (
                    <DropdownMenuItem
                      key={t.id}
                      onSelect={() => void controller.openThread(t.id)}
                      className={cn(t.id === controller.activeThreadId && "bg-accent")}
                    >
                      <span className="truncate">{t.title}</span>
                    </DropdownMenuItem>
                  ))
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label="New chat"
            onClick={() => {
              if (history) forgetLastChat();
              controller.reset();
            }}
          >
            <SquarePenIcon className="size-4" />
          </Button>
          {actions}
        </header>
        {intro && <div className="shrink-0 px-4 pb-2 text-muted-foreground text-sm">{intro}</div>}

        {empty && emptyState ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{emptyState(send)}</div>
        ) : empty ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-y-auto px-6 text-center">
            <div className="space-y-1.5">
              <h2 className="text-balance font-semibold text-xl tracking-tight">
                {greeting.title}
              </h2>
              {greeting.description && (
                <p className="text-balance text-muted-foreground text-sm">{greeting.description}</p>
              )}
            </div>
            {suggestions.length > 0 && (
              <div className="flex flex-wrap justify-center gap-2">
                {suggestions.map((s) => (
                  <Suggestion key={s.prompt} suggestion={s.prompt} onClick={send}>
                    {s.label}
                  </Suggestion>
                ))}
              </div>
            )}
          </div>
        ) : (
          <Conversation className="min-h-0 flex-1">
            <ConversationContent className="px-4">
              {describeStep
                ? transcriptBlocks(transcript.messages, partKey).map((block, at, all) =>
                    block.kind === "user" ? (
                      <Message key={block.key} from="user">
                        <MessageContent>
                          {block.message.content.map((part, i) => (
                            <TranscriptPart
                              key={partKey(block.message.id, i)}
                              part={part}
                              resultsById={resultsById}
                              controller={controller}
                            />
                          ))}
                        </MessageContent>
                      </Message>
                    ) : block.kind === "steps" ? (
                      <TurnSteps
                        key={block.key}
                        calls={block.calls}
                        results={resultsById}
                        describe={describeStep}
                        live={busy && at === all.length - 1}
                      />
                    ) : (
                      <Message key={block.key} from="assistant">
                        <MessageContent>
                          {block.parts.map(({ key, part }) => (
                            <TranscriptPart
                              key={key}
                              part={part}
                              resultsById={resultsById}
                              controller={controller}
                            />
                          ))}
                        </MessageContent>
                      </Message>
                    ),
                  )
                : transcript.messages
                    .filter((m) => m.role === "user" || m.role === "assistant")
                    .map((m) => (
                      <Message key={m.id} from={m.role === "user" ? "user" : "assistant"}>
                        <MessageContent>
                          {m.content.map((part, i) => (
                            <TranscriptPart
                              key={partKey(m.id, i)}
                              part={part}
                              resultsById={resultsById}
                              controller={controller}
                            />
                          ))}
                        </MessageContent>
                      </Message>
                    ))}

              {busy && transcript.messages.at(-1)?.role === "user" && (
                <Shimmer className="text-muted-foreground text-sm">Thinking…</Shimmer>
              )}

              {/* The agent asked a question; the run stays suspended until it's answered. */}
              {pendingSuspension && (
                <AskUserPrompt suspension={pendingSuspension} onAnswer={answerQuestion} />
              )}

              {/* Every tool is gated — without this the run parks forever. */}
              <ApprovalCards controller={controller} views={approvalViews} />
            </ConversationContent>
          </Conversation>
        )}

        {/* A failed turn says so, as the full shell does. Above the composer, so it shows on
          the empty state too (a first message can fail before any transcript exists). */}
        {transcript.error && (
          <p role="alert" className="shrink-0 px-4 pt-2 text-destructive text-sm">
            {errorWords
              ? errorWords(transcript.error)
              : `AgentController error: ${transcript.error}`}
          </p>
        )}

        {/* The kit's shared composer: Plan and attach on the left, dictate beside the send
          button, one rounded card. No model picker and no web search in a side panel. */}
        <div className={cn("shrink-0 p-3 pt-1", composerClassName)}>
          <Composer
            onSend={handleSend}
            status={busy ? "streaming" : status === "error" ? "error" : "ready"}
            models={false}
            webSearch={false}
            // While a question waits, words typed here answer it (the agent server takes a
            // message sent then as the answer).
            placeholder={
              pendingSuspension
                ? pendingSuspension.options?.length
                  ? "Or type your own answer…"
                  : "Type your answer…"
                : placeholder
            }
            attach={attach}
            toolsExtra={
              plan ? <PlanModeToggle on={planMode.on} onToggle={planMode.toggle} /> : undefined
            }
            className="m-0"
          />
        </div>
      </div>
    </ChatLinkProvider>
  );
}
