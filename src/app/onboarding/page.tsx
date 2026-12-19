"use client";

import { api } from "@convex/_generated/api";
import { useAction, useQuery } from "convex/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";

import { FullPageLoader } from "@/components/full-page-loader";
import { TOOLKIT_SETTINGS } from "@/components/settings/settings-pages";
import { START_TOUR_SEARCH } from "@/components/app-shell/dashboard-tour";
import { BrandStep } from "@/components/onboarding/brand-step";
import { BusinessQuestions } from "@/components/onboarding/business-questions";
import { ContentGoalsFlow } from "@/components/onboarding/content-goals-flow";
import { CreateTeamForm } from "@/components/onboarding/create-team-form";
import { PendingInvites } from "@/components/onboarding/pending-invites.paid";
import { Button } from "@/components/ui/button";
import { TeamContext } from "@/lib/team-context";
import { useGuardRedirect } from "@/lib/use-guard-redirect";
import { useTeam } from "@/lib/use-team";

// Name and brand, the four questions about the business (business-questions.tsx), then
// the four content goals screens (content-goals-flow.tsx).
const STEPS = 10;
const BUSINESS_STEPS = 4;

type Stage = "brand" | "business" | "goals";

/** What setting up reads about the team; each is undefined while loading, or without a team. */
function useSetupData(teamId: string | null) {
  const args = teamId ? { organizationId: teamId } : "skip";
  const connections = useQuery(api.integrations.toolkitConnections.list, args);
  const settings = useQuery(api.team.teamSettings.get, args);
  const goals = useQuery(api.storyboards.contentGoals.get, args);
  const offersOurs = useQuery(api.integrations.toolkitConnections.offersOurs, args);
  const loaded =
    connections !== undefined &&
    settings !== undefined &&
    goals !== undefined &&
    offersOurs !== undefined;
  return { connections, settings, goals, offersOurs, loaded };
}

/**
 * The team is put on our toolkit when it is made. Should that not have happened yet (the
 * toolkit was slow to answer), ask once more here, quietly: setting up carries on.
 */
function useLendToolkit(teamId: string | null, lendNow: boolean) {
  const connectOurs = useAction(api.integrations.toolkitConnections.connectOurs);
  const asked = useRef(false);
  useEffect(() => {
    if (!lendNow || !teamId || asked.current) return;
    asked.current = true;
    connectOurs({ organizationId: teamId }).catch(() => undefined);
  }, [lendNow, teamId, connectOurs]);
}

/** Naming a new team; someone invited to a team joins it instead of making one of their own. */
function TeamStage() {
  return (
    <PendingInvites
      otherwise={
        <>
          <p className="text-muted-foreground text-sm">Step 1 of {STEPS}</p>
          <div className="space-y-2">
            <h1 className="text-3xl font-bold">Name your team</h1>
            <p className="text-muted-foreground">
              A team holds your media, your brand and your automations.
            </p>
          </div>
          <CreateTeamForm />
        </>
      }
    />
  );
}

/** The logo and colour every automation uses, which can be skipped. */
function BrandStage({ team, onDone }: { team: { id: string; name: string }; onDone: () => void }) {
  return (
    <TeamContext.Provider value={team}>
      <p className="text-muted-foreground text-sm">Step 2 of {STEPS}</p>
      <div className="space-y-2">
        <h1 className="text-3xl font-bold">Add your brand</h1>
        <p className="text-muted-foreground">
          Your logo and colour, set once. Every automation that adds a logo or writes text uses them
          by itself.
        </p>
      </div>
      <BrandStep organizationId={team.id} onDone={onDone} />
      <p className="text-muted-foreground text-sm">
        Fonts, card template, intro, outro and music can be added later on the Brand page.
      </p>
      <Button variant="ghost" className="w-full" onClick={onDone}>
        Skip for now
      </Button>
    </TeamContext.Provider>
  );
}

/** Which screen setting up shows: a loader while anything is pending, then the stage. */
function screenOf(at: {
  status: "loading" | "signed-out" | "no-team" | "ready";
  loaded: boolean;
  leaving: boolean;
  alreadySetUp: boolean;
  stage: Stage | null;
}): "loader" | "team" | Stage {
  if (at.status === "loading" || at.status === "signed-out") return "loader";
  if (at.leaving || at.alreadySetUp) return "loader";
  if (at.status === "no-team") return "team";
  return at.loaded ? (at.stage ?? "brand") : "loader";
}

/**
 * Old "Connect your toolkit" links go to Settings, under Toolkit; a team that has set up
 * goes home; someone signed out goes to sign in.
 */
function useSetupRedirects(at: { signedOut: boolean; leaving: boolean; alreadySetUp: boolean }) {
  const router = useRouter();
  const { signedOut, leaving, alreadySetUp } = at;
  useGuardRedirect(signedOut ? "/sign-in" : null);
  useEffect(() => {
    if (leaving) router.replace(TOOLKIT_SETTINGS);
    else if (alreadySetUp) router.replace("/");
  }, [alreadySetUp, leaving, router]);
}

/** The business questions or the content goals, counted after the team and brand. */
function LaterStage({
  stage,
  teamId,
  hasToolkit,
  onGoals,
}: {
  stage: "business" | "goals";
  teamId: string;
  hasToolkit: boolean;
  onGoals: () => void;
}) {
  const router = useRouter();
  if (stage === "business") {
    return (
      <BusinessQuestions
        organizationId={teamId}
        stepsBefore={2}
        stepsTotal={STEPS}
        onDone={onGoals}
      />
    );
  }
  return (
    <ContentGoalsFlow
      organizationId={teamId}
      stepsBefore={2 + BUSINESS_STEPS}
      stepsTotal={STEPS}
      hasToolkit={hasToolkit}
      // Once setting up is done, Home starts the tour of the dashboard for someone who has
      // not had it.
      onFinish={() => router.replace(`/${START_TOUR_SEARCH}`)}
    />
  );
}

/** A stage of setting up once the team exists: its brand, then the later questions. */
function TeamScreen({
  screen,
  team,
  hasToolkit,
  onBusiness,
  onGoals,
}: {
  screen: Stage;
  team: { id: string; name: string };
  hasToolkit: boolean;
  onBusiness: () => void;
  onGoals: () => void;
}) {
  if (screen === "brand") {
    return (
      <div className="w-full max-w-md space-y-6">
        <BrandStage team={team} onDone={onBusiness} />
      </div>
    );
  }
  return (
    <div className="w-full max-w-2xl">
      <LaterStage stage={screen} teamId={team.id} hasToolkit={hasToolkit} onGoals={onGoals} />
    </div>
  );
}

/**
 * Setting up, in order: name the team, the brand every automation uses, what the business
 * does, who it is for and what it promises, then what the team makes: where it posts, the ready-made automations that fit, and a first upload. Nobody
 * is asked about a toolkit: a new team is put on the one the operator lends (when there is
 * one), and a team that wants its own sets it in Settings, under Toolkit. On a copy that
 * lends none, the last screen says automations start once a toolkit is connected there.
 * `/onboarding?toolkit=connect` (old "Connect your toolkit" links) goes to that page.
 */
function Onboarding() {
  const oldConnectLink = useSearchParams().get("toolkit") === "connect";
  const state = useTeam();
  const team = state.status === "ready" ? state.team : null;
  const teamId = team?.id ?? null;
  const { connections, goals, offersOurs, loaded } = useSetupData(teamId);
  const [stage, setStage] = useState<Stage | null>(null);
  const toGoals = useCallback(() => setStage("goals"), []);

  // A team that answered what it makes has set up already.
  const alreadySetUp = stage === null && goals?.answered === true;
  const leaving = oldConnectLink && teamId !== null;
  useSetupRedirects({ signedOut: state.status === "signed-out", leaving, alreadySetUp });
  useLendToolkit(teamId, offersOurs === true && connections?.length === 0);

  const screen = screenOf({ status: state.status, loaded, leaving, alreadySetUp, stage });
  if (screen === "loader" || (screen !== "team" && !team)) return <FullPageLoader />;
  return (
    <section className="flex min-h-screen w-full items-center justify-center px-4 py-10">
      {screen === "team" ? (
        <div className="w-full max-w-md space-y-6">
          <TeamStage />
        </div>
      ) : (
        <TeamScreen
          screen={screen}
          team={team!}
          // Uploads go to the toolkit's storage, so the first upload needs one: ours (being
          // connected now) or the team's own.
          hasToolkit={(connections?.length ?? 0) > 0 || offersOurs === true}
          onBusiness={() => setStage("business")}
          onGoals={toGoals}
        />
      )}
    </section>
  );
}

/**
 * Pages are kept alive between visits, so each address gets its own copy of the screens:
 * an old toolkit link goes to Settings, not to where an earlier visit left off.
 */
function ByAddress() {
  return <Onboarding key={useSearchParams().toString()} />;
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <ByAddress />
    </Suspense>
  );
}
