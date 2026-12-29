"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { isSupportCategory, type SupportCategory } from "@convex/lib/supportCategories";
import { ArrowLeft, Bug, MessageCircleQuestion } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useActiveTeam } from "@/lib/team-context";

import { OtherWays, Topics, YourQuestions } from "./help-home";
import { RunItYourself } from "./run-it-yourself";
import { NewRequest, RequestConversation } from "./help-request";

export { describeBrowser } from "./help-parts";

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
  const requests = useQuery(api.team.support.mine, {});
  const contact = useQuery(api.team.support.contact, {});
  // Anyone on the team asks questions; only its owners and admins report problems.
  const canReport = useQuery(api.team.support.canReportProblem, { organizationId: team.id });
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

      <RunItYourself />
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

/** In place of Report a problem for a team member: problems come from owners and admins. */
function OwnersOnly() {
  return (
    <p className="text-muted-foreground max-w-xl py-4 text-sm" data-owners-only>
      Only a team owner or admin can report a problem. Ask one of them, or ask a question.
    </p>
  );
}
