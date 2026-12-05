"use client";

import { api } from "@convex/_generated/api";
import Bowser from "bowser";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  categoryForPage,
  isSupportCategory,
  SUPPORT_CATEGORIES,
  type SupportCategory,
} from "@convex/lib/supportCategories";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Bug,
  CheckCircle2,
  Globe,
  History,
  type LucideIcon,
  Mail,
  MessageCircleQuestion,
  MonitorSmartphone,
  PlayCircle,
  SendHorizontal,
  Users,
} from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LIST_ROW_LINK, LIST_ROWS } from "@/components/ui/item-list";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { showAgent } from "@/lib/agent-open";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";
import { EXPLAINERS, lengthOf, videoUrl } from "@/lib/watch-how";

import { CATEGORY_ICONS, CategoryLabel, CategoryPicker, ViaLabel } from "./categories";
import { Composer, listTime, MessageList } from "./conversation";

type Request = FunctionReturnType<typeof api.support.mine>[number];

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
export function requestStatus(request: Pick<Request, "fixed" | "status" | "answered" | "unread">): {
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

function StatusLabel({ request, className }: { request: Request; className?: string }) {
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

/**
 * Get Help, laid out the way Intercom's Messenger Home and Vercel's Support Center are:
 * a front page with the person's own questions on top, then "what is it about?" as a set
 * of topics that each start a question already filed, then the other ways in (the
 * assistant, the how-to videos, email). A question or a new one opens on its own page,
 * with what support sees beside it, as Plain and Linear show an issue's details.
 * Grouping is by space and type, not boxes or grey panels.
 */
export function HelpView() {
  const team = useActiveTeam();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const requests = useQuery(api.support.mine, {});
  const contact = useQuery(api.support.contact, {});
  // Anyone on the team asks questions; only its owners and admins report problems.
  const canReport = useQuery(api.support.canReportProblem, { organizationId: team.id });
  const selected = search.get("ticket");
  const problem = search.get("new") === "problem";
  const writing = search.get("new") === "1" || problem;
  const cameFrom = search.get("from") ?? undefined;
  const topicParam = search.get("topic");
  const topic = isSupportCategory(topicParam) ? topicParam : null;

  const go = (params: Record<string, string | null>) => {
    const next = new URLSearchParams(search.toString());
    for (const [key, value] of Object.entries(params)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    const tail = next.toString();
    router.replace(tail ? `${pathname}?${tail}` : pathname, { scroll: false });
  };
  const home = () => go({ ticket: null, new: null, topic: null });
  const ask = (category?: SupportCategory) =>
    go({ new: "1", ticket: null, topic: category ?? null });

  if (writing) {
    return (
      <Shell back={home}>
        {problem && canReport === false ? (
          <OwnersOnly />
        ) : (
          <NewRequest
            key={`${problem ? "problem" : "question"}-${topic ?? ""}`}
            organizationId={team.id}
            teamName={team.name}
            page={cameFrom}
            problem={problem}
            topic={topic}
            onSent={(ticketId) => go({ ticket: ticketId, new: null, topic: null })}
          />
        )}
      </Shell>
    );
  }

  if (selected) {
    return (
      <Shell back={home}>
        <RequestConversation ticketId={selected} />
      </Shell>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-14 pb-10">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div className="grid max-w-xl gap-2">
          <h1 className="text-3xl font-semibold tracking-tight text-balance">Get Help</h1>
          <p className="text-muted-foreground text-[15px] leading-relaxed text-pretty">
            Ask us anything about takewon, or tell us what went wrong. We answer right here and
            email you when we do.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canReport && (
            <Button variant="outline" onClick={() => go({ new: "problem", ticket: null })}>
              <Bug />
              Report a Problem
            </Button>
          )}
          <Button onClick={() => ask()}>
            <MessageCircleQuestion />
            Ask a Question
          </Button>
        </div>
      </header>

      {requests === undefined ? (
        <Skeleton className="h-40 w-full rounded-2xl" />
      ) : (
        requests.length > 0 && (
          <YourQuestions requests={requests} onOpen={(id) => go({ ticket: id, new: null })} />
        )
      )}

      <Topics onPick={ask} />

      <OtherWays email={contact?.email ?? null} />
    </div>
  );
}

/** A question's page or the form: a way back to Get Help, then the page itself. */
function Shell({ back, children }: { back: () => void; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 pb-10">
      <div>
        <Button variant="ghost" size="sm" className="text-muted-foreground -ml-2.5" onClick={back}>
          <ArrowLeft />
          Get Help
        </Button>
      </div>
      {children}
    </div>
  );
}

function SectionHeading({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="grid gap-1">
        <h2 id={id} className="text-lg font-semibold tracking-tight">
          {title}
        </h2>
        {note && <p className="text-muted-foreground text-sm">{note}</p>}
      </div>
      {children}
    </div>
  );
}

/** The person's questions, open ones first, with where each stands. */
function YourQuestions({
  requests,
  onOpen,
}: {
  requests: Request[];
  onOpen: (ticketId: string) => void;
}) {
  const open = requests.filter((r) => r.status === "open");
  const done = requests.filter((r) => r.status !== "open");
  const [show, setShow] = useState<"open" | "done">(open.length > 0 ? "open" : "done");
  const shown = show === "open" ? open : done;
  const count = (n: number) =>
    n > 0 ? <span className="text-muted-foreground tabular-nums">{n}</span> : null;
  return (
    <section aria-labelledby="your-questions" className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="your-questions" className="text-lg font-semibold tracking-tight">
          Your Questions
        </h2>
        <Segmented
          aria-label="Show"
          className="w-fit"
          value={show}
          onValueChange={setShow}
          options={[
            {
              value: "open",
              label: (
                <span className="inline-flex items-center gap-1.5 px-1">
                  Open {count(open.length)}
                </span>
              ),
            },
            {
              value: "done",
              label: (
                <span className="inline-flex items-center gap-1.5 px-1">
                  Solved {count(done.length)}
                </span>
              ),
            },
          ]}
        />
      </div>
      {shown.length === 0 ? (
        <p className="text-muted-foreground py-3 text-sm">
          {show === "open"
            ? "Nothing open. Every question you asked has been solved."
            : "Nothing solved yet."}
        </p>
      ) : (
        <ul className={LIST_ROWS}>
          {shown.map((request) => (
            <RequestRow key={request.id} request={request} onOpen={() => onOpen(request.id)} />
          ))}
        </ul>
      )}
    </section>
  );
}

function RequestRow({ request, onOpen }: { request: Request; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        data-request={request.unread ? "new" : "seen"}
        className={`${LIST_ROW_LINK} focus-visible:ring-ring/50 grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 text-left outline-none focus-visible:ring-3 md:grid-cols-[minmax(0,1fr)_12rem_11rem_4.5rem]`}
      >
        <span className="grid min-w-0 gap-0.5">
          <span
            className={cn("truncate text-sm", request.unread ? "font-semibold" : "font-medium")}
          >
            {request.subject}
          </span>
          <span className="text-muted-foreground truncate text-sm">{request.preview}</span>
        </span>
        <CategoryLabel category={request.category} className="text-xs max-md:hidden" />
        <StatusLabel request={request} className="max-md:col-start-1 max-md:row-start-2" />
        <span className="text-muted-foreground text-right text-xs tabular-nums max-md:col-start-2 max-md:row-start-1 max-md:self-start">
          {listTime(request.lastMessageAt)}
        </span>
      </button>
    </li>
  );
}

/** Every topic starts a question already filed under it. */
function Topics({ onPick }: { onPick: (category: SupportCategory) => void }) {
  return (
    <section aria-labelledby="help-topics" className="grid gap-4">
      <div className="grid gap-1">
        <h2 id="help-topics" className="text-lg font-semibold tracking-tight">
          What Do You Need Help With?
        </h2>
        <p className="text-muted-foreground text-sm">
          Pick a topic and write your question. It goes to the right person straight away.
        </p>
      </div>
      {/* Nine topics: three rows of three on a wide screen; in two columns the last one,
          Something Else, takes the whole row so none sits alone beside a gap. */}
      <ul className="-mx-3 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
        {SUPPORT_CATEGORIES.map((category) => {
          const Icon = CATEGORY_ICONS[category.id];
          return (
            <li key={category.id} className="sm:max-lg:last:odd:col-span-2">
              <button
                type="button"
                onClick={() => onPick(category.id)}
                data-topic={category.id}
                className="group hover:bg-muted/70 focus-visible:ring-ring/50 flex h-full w-full items-start gap-3 rounded-xl px-3 py-3 text-left outline-none transition-colors focus-visible:ring-3"
              >
                <span className="bg-foreground/[0.055] text-foreground/80 grid size-9 shrink-0 place-items-center rounded-lg transition-colors group-hover:bg-background">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="grid min-w-0 gap-0.5 pt-0.5">
                  <span className="text-sm font-medium">{category.title}</span>
                  <span className="text-muted-foreground text-[13px] leading-snug">
                    {category.hint}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Way({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
  action: ReactNode;
}) {
  return (
    <div className="grid content-start gap-2">
      <Icon className="text-foreground/80 size-5" aria-hidden="true" />
      <h3 className="pt-1 text-sm font-semibold">{title}</h3>
      <p className="text-muted-foreground text-sm leading-relaxed">{children}</p>
      <div className="pt-1 text-sm">{action}</div>
    </div>
  );
}

const linkClass =
  "text-foreground inline-flex items-center gap-1 font-medium pointer-coarse:min-h-10 underline-offset-4 hover:underline";

/**
 * The other ways in: the assistant, which can often fix things at once and opens a
 * question here when it can't; the how-to videos; and email.
 */
function OtherWays({ email }: { email: string | null }) {
  const [watching, setWatching] = useState(false);
  return (
    <section aria-labelledby="other-ways" className="grid gap-6" data-other-ways>
      <SectionHeading id="other-ways" title="Other Ways to Reach Us" />
      <div className="grid gap-x-10 gap-y-8 sm:grid-cols-3">
        <Way
          icon={Bot}
          title="The Assistant"
          action={
            <button type="button" onClick={() => showAgent(true)} className={linkClass}>
              Ask the Assistant
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </button>
          }
        >
          It can often fix it right away, and opens a question here for you when it can&apos;t.
        </Way>
        <Way
          icon={PlayCircle}
          title="How-To Videos"
          action={
            <button
              type="button"
              onClick={() => setWatching(!watching)}
              aria-expanded={watching}
              aria-controls="help-videos"
              className={linkClass}
            >
              {watching ? "Hide the Videos" : "Watch the Videos"}
              <ArrowRight
                className={cn("size-3.5 transition-transform", watching && "rotate-90")}
                aria-hidden="true"
              />
            </button>
          }
        >
          Short videos on every part of takewon, from your first automation to approvals.
        </Way>
        {email && (
          <Way
            icon={Mail}
            title="Email"
            action={
              <a href={`mailto:${email}`} className={linkClass}>
                {email}
              </a>
            }
          >
            Rather write from your inbox? Answers come back there too.
          </Way>
        )}
      </div>
      {watching && <HelpVideos />}
    </section>
  );
}

/** In place of Report a problem for a team member: problems come from owners and admins. */
function OwnersOnly() {
  return (
    <p className="text-muted-foreground max-w-xl py-4 text-sm" data-owners-only>
      Only a team owner or admin can report a problem. Ask one of them, or ask a question.
    </p>
  );
}

/** A detail beside a question or the form: a label over its value. */
function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="min-w-0 text-sm break-words">{children}</dd>
    </div>
  );
}

const when = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function RequestConversation({ ticketId }: { ticketId: string }) {
  const data = useQuery(api.support.conversation, { ticketId });
  const reply = useMutation(api.support.reply);
  const close = useMutation(api.support.close);
  const markRead = useMutation(api.support.markRead);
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

function NewRequest({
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
  const open = useMutation(api.support.open);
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

/**
 * Every how-to video, playing in the page: the one picked on the left, the full list
 * beside it. It opens in place and pushes nothing aside; Watch how in the bar along the
 * top stays the way to see a page's own videos, so Get Help has this one place only.
 */
function HelpVideos() {
  const [playing, setPlaying] = useState(EXPLAINERS[0].slug);
  const current = EXPLAINERS.find((video) => video.slug === playing) ?? EXPLAINERS[0];
  return (
    <div
      id="help-videos"
      role="region"
      aria-label="How-To Videos"
      className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_18rem]"
    >
      <div className="grid content-start gap-3">
        {/* The videos' captions are drawn into the picture, so they need no captions track. */}
        <video
          key={current.slug}
          src={videoUrl(current.slug)}
          controls
          playsInline
          preload="metadata"
          className="aspect-video w-full rounded-xl bg-black"
        />
        <p className="text-sm font-medium">
          {current.title}{" "}
          <span className="text-muted-foreground font-normal tabular-nums">
            {lengthOf(current.seconds)}
          </span>
        </p>
      </div>
      <ul
        aria-label="All videos"
        className="-mx-2 grid max-h-[26rem] content-start gap-0.5 overflow-y-auto"
      >
        {EXPLAINERS.map((video) => (
          <li key={video.slug}>
            <button
              type="button"
              onClick={() => setPlaying(video.slug)}
              aria-current={video.slug === current.slug ? "true" : undefined}
              className={cn(
                "focus-visible:ring-ring/50 flex w-full items-baseline justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-sm outline-none transition-colors focus-visible:ring-3",
                video.slug === current.slug ? "row-selected" : "hover:bg-muted/70",
              )}
            >
              <span className="truncate">{video.title}</span>
              <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                {lengthOf(video.seconds)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
