import type { api } from "@convex/_generated/api";
import Bowser from "bowser";
import type { FunctionReturnType } from "convex/server";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type Request = FunctionReturnType<typeof api.team.support.mine>[number];

/** "Firefox 140 on Windows 11", for support; nothing is sent when it can't be read. */
export function describeBrowser(userAgent: string): string | undefined {
  if (!userAgent) return undefined;
  const parsed = Bowser.parse(userAgent);
  const browser = [parsed.browser.name, parsed.browser.version?.split(".")[0]]
    .filter(Boolean)
    .join(" ");
  const os = [parsed.os.name, parsed.os.versionName ?? parsed.os.version].filter(Boolean).join(" ");
  const both = [browser, os].filter(Boolean).join(" on ");
  return both || undefined;
}

/** Where a request stands, in the person's words, and the tone of its dot. */
function requestStatus(request: Pick<Request, "fixed" | "status" | "answered" | "unread">): {
  label: string;
  tone: "new" | "waiting" | "answered" | "done";
} {
  if (request.fixed) return { label: "Fixed", tone: "done" };
  if (request.status === "closed") return { label: "Solved", tone: "done" };
  if (request.answered) {
    return request.unread
      ? { label: "New Answer", tone: "new" }
      : { label: "Answered", tone: "answered" };
  }
  return { label: "Waiting for an Answer", tone: "waiting" };
}

const TONE_DOT = {
  new: "bg-sky-500",
  waiting: "bg-amber-400",
  answered: "bg-foreground/35",
  done: "bg-emerald-500",
} as const;

export function StatusLabel({ request, className }: { request: Request; className?: string }) {
  const { label, tone } = requestStatus(request);
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 text-xs",
        tone === "new" ? "text-foreground font-medium" : "text-muted-foreground",
        className,
      )}
      data-status={tone}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", TONE_DOT[tone])} aria-hidden="true" />
      {label}
    </span>
  );
}

export const linkClass =
  "text-foreground inline-flex items-center gap-1 font-medium pointer-coarse:min-h-10 underline-offset-4 hover:underline";

/** A detail beside a question or the form: a label over its value. */
export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="min-w-0 text-sm break-words">{children}</dd>
    </div>
  );
}
