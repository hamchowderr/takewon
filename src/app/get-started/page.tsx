"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import { START_TOUR_SEARCH } from "@/components/app-shell/dashboard-tour";
import { FullPageLoader } from "@/components/full-page-loader";
import { BusinessQuestions } from "@/components/onboarding/business-questions";
import { ContentGoalsFlow } from "@/components/onboarding/content-goals-flow";
import { useGuardRedirect } from "@/lib/use-guard-redirect";
import { useTeam } from "@/lib/use-team";

/**
 * What the team makes, for a team that set up before these questions were asked, or
 * wants to answer them again: the same four screens that end setting up. A team that was
 * never asked about its business is asked that first.
 */
export default function GetStartedPage() {
  const router = useRouter();
  const state = useTeam();
  const ready = state.status === "ready" ? { organizationId: state.team.id } : "skip";
  const connections = useQuery(api.integrations.toolkitConnections.list, ready);
  const business = useQuery(api.team.business.get, ready);
  // Asked about the business on this visit; fixed when the page opens, so answering
  // does not skip ahead.
  const [askBusiness, setAskBusiness] = useState<boolean | null>(null);
  const toGoals = useCallback(() => setAskBusiness(false), []);
  useGuardRedirect(
    state.status === "signed-out" ? "/sign-in" : state.status === "no-team" ? "/onboarding" : null,
  );
  if (state.status !== "ready" || connections === undefined || business === undefined) {
    return <FullPageLoader />;
  }
  const asking = askBusiness ?? (!business.answered && business.canEdit);
  if (askBusiness === null && asking) setAskBusiness(true);
  return (
    <section className="flex min-h-screen w-full items-center justify-center px-4 py-10">
      <div className="w-full max-w-2xl">
        {asking ? (
          <BusinessQuestions
            organizationId={state.team.id}
            stepsBefore={0}
            stepsTotal={8}
            onDone={toGoals}
          />
        ) : (
          <ContentGoalsFlow
            organizationId={state.team.id}
            {...(askBusiness === false ? { stepsBefore: 4, stepsTotal: 8 } : {})}
            hasToolkit={connections.length > 0}
            onFinish={() =>
              router.replace(`/${START_TOUR_SEARCH}`, { transitionTypes: ["nav-back"] })
            }
          />
        )}
      </div>
    </section>
  );
}
