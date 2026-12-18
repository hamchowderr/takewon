"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * The Agent page's list look, the same as its Tools tab: an icon in a small tile, the name
 * with one line under it, and what it is set to on the right. Rows sit on the page itself,
 * one under the other, so a tab reads as one list and not a stack of boxes.
 */
export function AgentList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="flex flex-col">
      {children}
    </ul>
  );
}

export function AgentRow({
  icon,
  name,
  line,
  trailing,
  onOpen,
  openLabel,
  href,
  dim,
  ...data
}: {
  icon: ReactNode;
  name: ReactNode;
  line?: ReactNode;
  /** What it is set to, or how it stands, on the right. */
  trailing?: ReactNode;
  /** The row opens something: the name is a button and a chevron shows. */
  onOpen?: () => void;
  /** What a screen reader hears for the name, when it should say more than the name. */
  openLabel?: string;
  href?: string;
  dim?: boolean;
} & { [key: `data-${string}`]: string | undefined }) {
  const opens = Boolean(onOpen || href);
  const stretch =
    "text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-3 focus-visible:after:ring-ring/50";
  const title = (
    <span className={cn("text-sm font-medium", dim && "text-muted-foreground")}>{name}</span>
  );
  return (
    <li
      {...data}
      className={cn(
        "relative -mx-2 flex min-h-14 items-center gap-3 rounded-lg px-2 py-2",
        opens && "hover:bg-muted/60 transition-colors",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "bg-muted flex size-8 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4",
          dim ? "text-muted-foreground/60" : "text-foreground",
        )}
      >
        {icon}
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        {href ? (
          <Link href={href} aria-label={openLabel} className={cn(stretch, "truncate")}>
            {title}
          </Link>
        ) : onOpen ? (
          <button
            type="button"
            onClick={onOpen}
            aria-label={openLabel}
            className={cn(stretch, "truncate")}
          >
            {title}
          </button>
        ) : (
          title
        )}
        {line && <span className="text-muted-foreground line-clamp-1 text-sm">{line}</span>}
      </div>
      {(trailing || opens) && (
        <div className="text-muted-foreground relative z-10 flex shrink-0 items-center gap-2 text-sm">
          {trailing}
          {opens && <ChevronRight className="size-4" aria-hidden="true" />}
        </div>
      )}
    </li>
  );
}

/** An empty list: what would be here, and the one or two things that fill it. */
export function AgentEmpty({
  icon,
  title,
  children,
  actions,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 py-2">
      <span
        aria-hidden="true"
        className="bg-muted text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4"
      >
        {icon}
      </span>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="text-sm font-medium">{title}</p>
          <p className="text-muted-foreground max-w-prose text-sm text-pretty">{children}</p>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}
