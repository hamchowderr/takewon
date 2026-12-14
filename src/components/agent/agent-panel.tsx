"use client";

import { AGENT } from "@takewon/review-core";
import {
  Captions,
  Inbox,
  ListChecks,
  PanelRightClose,
  Scissors,
  SearchCheck,
  Workflow,
} from "lucide-react";
import { useRouter } from "next/navigation";

import { ChatPanel } from "@/components/chat-panel/chat-panel";
import { Face } from "@/components/review/person";
import { Button } from "@/components/ui/button";

import { AgentStarters, type Starter } from "./agent-starters";
import { APPROVAL_VIEWS } from "./approval-views";
import { stepLine } from "./step-line";
import { errorWords } from "./tool-words";
import { useChatFileProps } from "@/components/agent/chat-files";

/** The rows an empty chat offers: about this automation on one, about the team elsewhere. */
export function panelStarters(onAutomation: boolean): Starter[] {
  if (onAutomation) {
    return [
      {
        icon: ListChecks,
        label: "Explain this automation",
        prompt: "Explain what this automation does, step by step.",
      },
      {
        icon: SearchCheck,
        label: "Check it for problems",
        prompt: "Check this automation for anything missing or wrong.",
      },
      {
        icon: Captions,
        label: "Add captions to every clip",
        prompt: "Add captions in our brand style to every clip this automation makes.",
      },
    ];
  }
  return [
    {
      icon: Workflow,
      label: "What do I have?",
      prompt: "List my automations and say which are switched on.",
    },
    {
      icon: Scissors,
      label: "Clips from each new recording",
      prompt:
        "Build an automation that makes short clips with captions from each new recording I upload.",
    },
    {
      icon: Inbox,
      label: "What is waiting for me?",
      prompt: "What is waiting for me to approve, and what failed this week?",
    },
  ];
}

export function AgentPanel({
  onAutomation,
  onClose,
}: {
  onAutomation: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const chatFiles = useChatFileProps();
  return (
    <ChatPanel
      {...chatFiles}
      title="Agent"
      plan={false}
      className="bg-sidebar [--chat-panel-header-height:4rem]"
      placeholder={onAutomation ? "Describe a change to this automation" : "Describe an automation"}
      empty={(send) => (
        <div className="flex flex-col gap-6 px-5 pt-4 pb-6">
          <div className="flex flex-col gap-3">
            <Face id={AGENT.id} name="takewon" className="size-9 rounded-lg" />
            <div className="flex flex-col gap-1">
              <h2 className="text-lg font-semibold tracking-tight">
                {onAutomation ? "Change this automation" : "What should run by itself?"}
              </h2>
              <p className="text-muted-foreground text-sm text-pretty">
                {onAutomation
                  ? "Ask what it does, or describe a change. It asks before it changes anything."
                  : "Describe it and the agent builds the automation. It asks before it changes anything."}
              </p>
            </div>
          </div>
          <AgentStarters starters={panelStarters(onAutomation)} onPick={send} />
        </div>
      )}
      approvalViews={APPROVAL_VIEWS}
      describeStep={stepLine}
      errorWords={errorWords}
      onNavigate={(href) => router.push(href)}
      actions={
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-keyshortcuts="Meta+J Control+J"
          onClick={onClose}
        >
          <PanelRightClose />
          <span className="sr-only">Close the agent</span>
        </Button>
      }
    />
  );
}
