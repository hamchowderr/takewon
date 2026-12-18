"use client";

import { api } from "@convex/_generated/api";
import { categoryForPage, type SupportCategory } from "@convex/lib/supportCategories";
import { useMutation, useQuery } from "convex/react";
import {
  CheckCircle2,
  Globe,
  History,
  type LucideIcon,
  MonitorSmartphone,
  SendHorizontal,
  Users,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { showAgent } from "@/lib/agent-open";
import { errorMessage } from "@/lib/catalog";

import { CategoryLabel, CategoryPicker, ViaLabel } from "./categories";
import { Composer, MessageList } from "./conversation";
import { describeBrowser, Detail, linkClass, StatusLabel } from "./help-parts";

const when = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function RequestConversation({ ticketId }: { ticketId: string }) {
  const data = useQuery(api.team.support.conversation, { ticketId });
  const reply = useMutation(api.team.support.reply);
  const close = useMutation(api.team.support.close);
  const markRead = useMutation(api.team.support.markRead);
  const unread = data?.ticket.unread;

  useEffect(() => {
    if (unread) void markRead({ ticketId });
  }, [unread, ticketId, markRead]);

  if (data === undefined) return <Skeleton className="h-64 rounded-2xl" />;
  if (data === null) {
    return (
      <p className="text-muted-foreground py-4 text-sm">That question isn&apos;t here any more.</p>
    );
  }
  const { ticket, messages } = data;
  return (
    <div className="grid gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1fr)_15rem]">
      <div className="grid min-w-0 content-start gap-8">
        <h1 className="text-2xl font-semibold tracking-tight text-balance break-words">
          {ticket.subject}
        </h1>
        <MessageList messages={messages} mine="customer" />
        <Composer
          placeholder={
            ticket.status === "closed"
              ? "Writing again opens this question again."
              : "Add more, or answer support."
          }
          onSend={(body) => reply({ ticketId, body })}
        />
      </div>
      <aside aria-label="About this question" className="grid content-start gap-6 lg:pt-2">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-1">
          <Detail label="Status">
            <StatusLabel request={ticket} className="text-sm" />
          </Detail>
          <Detail label="Question">#{ticket.number}</Detail>
          {ticket.category && (
            <Detail label="Topic">
              <CategoryLabel category={ticket.category} className="text-foreground" />
            </Detail>
          )}
          <Detail label="Last Update">{when.format(ticket.lastMessageAt)}</Detail>
          {ticket.via && (
            <Detail label="Opened By">
              <ViaLabel via={ticket.via} className="text-foreground" />
            </Detail>
          )}
        </dl>
        {ticket.status === "open" && (
          <Button
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={() => void close({ ticketId })}
          >
            <CheckCircle2 />
            This Is Solved
          </Button>
        )}
      </aside>
    </div>
  );
}

export function NewRequest({
  organizationId,
  teamName,
  page,
  problem = false,
  topic,
  onSent,
}: {
  organizationId: string;
  teamName: string;
  page?: string;
  /** "Report a problem": something broke, so it starts on automations and runs. */
  problem?: boolean;
  /** The topic picked on Get Help, if one was. */
  topic: SupportCategory | null;
  onSent: (ticketId: string) => void;
}) {
  const open = useMutation(api.team.support.open);
  // The topic they picked, else a first guess from the page they came from.
  const [category, setCategory] = useState<SupportCategory | null>(
    () => topic ?? categoryForPage(page) ?? (problem ? "automations" : null),
  );
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The page only renders in the browser (it reads the address), so navigator is there.
  const [browser] = useState(() =>
    typeof navigator === "undefined" ? undefined : describeBrowser(navigator.userAgent),
  );
  const ready = category !== null && subject.trim() !== "" && body.trim() !== "";
  const title = problem ? "Report a Problem" : "Ask a Question";

  async function submit() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const { ticketId } = await open({
        organizationId,
        category,
        subject,
        body,
        ...(page ? { page } : {}),
        ...(browser ? { browser } : {}),
        ...(problem ? { problem } : {}),
      });
      onSent(ticketId);
    } catch (caught) {
      setError(errorMessage(caught, "That didn't send. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <form
        className="grid min-w-0 content-start gap-8"
        aria-label={title}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="grid gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="text-muted-foreground text-sm">
            {problem
              ? "Tell us what broke. Support sees your team's latest runs with it."
              : "We answer here and email you when we do."}
          </p>
        </div>
        <fieldset className="grid gap-3">
          <legend className="mb-3 text-sm font-medium">What is it about?</legend>
          <CategoryPicker value={category} onChange={setCategory} />
        </fieldset>
        <div className="grid gap-2">
          <Label htmlFor="help-subject">Subject</Label>
          <Input
            id="help-subject"
            value={subject}
            maxLength={200}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="Captions are a second late"
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="help-body">Details</Label>
          <Textarea
            id="help-body"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                void submit();
              }
            }}
            placeholder="What you did, what you expected, and what happened instead."
            className="min-h-40"
          />
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {error && (
            <p className="text-destructive mr-auto text-sm" role="alert">
              {error}
            </p>
          )}
          <span className="text-muted-foreground text-xs max-sm:hidden">
            Ctrl or ⌘ with Enter sends.
          </span>
          <Button type="submit" disabled={busy || !ready}>
            <SendHorizontal />
            Send
          </Button>
        </div>
      </form>

      <aside aria-label="Sent with it" className="grid content-start gap-5 lg:pt-1">
        <div className="grid gap-1">
          <h2 className="text-sm font-semibold">Sent With It</h2>
          <p className="text-muted-foreground text-xs leading-relaxed">
            So you don&apos;t have to explain any of it.
          </p>
        </div>
        <ul className="grid gap-4 text-sm">
          <SentItem icon={Users} label="Your Team">
            {teamName}
          </SentItem>
          {page && (
            <SentItem icon={Globe} label="The Page You Came From">
              <span className="font-mono text-xs">{page}</span>
            </SentItem>
          )}
          {browser && (
            <SentItem icon={MonitorSmartphone} label="Your Browser">
              {browser}
            </SentItem>
          )}
          <SentItem icon={History} label="Your Latest Runs">
            With the steps of your latest failed run.
          </SentItem>
        </ul>
        <p className="text-muted-foreground text-xs leading-relaxed">
          In a hurry?{" "}
          <button type="button" onClick={() => showAgent(true)} className={linkClass}>
            Ask the Assistant
          </button>{" "}
          first. It can often fix it right away.
        </p>
      </aside>
    </div>
  );
}

function SentItem({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3">
      <Icon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span className="grid min-w-0 gap-0.5">
        <span className="text-xs font-medium">{label}</span>
        <span className="text-muted-foreground min-w-0 text-xs break-words">{children}</span>
      </span>
    </li>
  );
}
