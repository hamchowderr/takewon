"use client";

import { api } from "@convex/_generated/api";
import {
  CONTENT_KINDS,
  POSTING_APPS,
  type PostingAppId,
  type Starter,
  STARTERS,
  recordsMeetings,
  starterOf,
  suggestedStarters,
} from "@takewon/automation-core";
import { useMutation, useQuery } from "convex/react";
import {
  ArrowRight,
  Briefcase,
  Church,
  Gamepad2,
  type LucideIcon,
  Megaphone,
  Mic,
  Music,
  Presentation,
  Rocket,
} from "lucide-react";
import Link from "next/link";
import * as analytics from "@/lib/analytics";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/format";
import { cn } from "@/lib/utils";

import { PostingAppLogo } from "./posting-app-logo";

import { Heading, type Made, Picked, SuggestedRow, tile, ToolkitNext } from "./content-goals-parts";
import { FirstUpload } from "./content-goals-upload";

const KIND_ICONS: Record<string, LucideIcon> = {
  coaching: Presentation,
  podcast: Mic,
  talks: Church,
  music: Music,
  streams: Gamepad2,
  clients: Briefcase,
  entrepreneurs: Rocket,
  business: Megaphone,
};

type Stage = "kinds" | "apps" | "turn-on" | "upload";
const STAGES: Stage[] = ["kinds", "apps", "turn-on", "upload"];

/**
 * Asks what the team makes and where it posts, switches on the ready-made automations
 * that fit, then takes a first upload so they start on something real. Modeled on the
 * way Opus Clip and Descript ask what you make before your first project, one question
 * per screen as in Linear's setup.
 */
export function ContentGoalsFlow({
  organizationId,
  stepsBefore = 0,
  stepsTotal = STAGES.length,
  hasToolkit = true,
  onFinish,
}: {
  organizationId: string;
  /** Setting-up steps already done before these, for the "Step 4 of 7" line. */
  stepsBefore?: number;
  stepsTotal?: number;
  /** Without a toolkit there is nowhere to upload to, so the last screen says what is next. */
  hasToolkit?: boolean;
  onFinish: () => void;
}) {
  const saved = useQuery(api.storyboards.contentGoals.get, { organizationId });
  const save = useMutation(api.storyboards.contentGoals.save);
  const turnOn = useMutation(api.storyboards.contentGoals.turnOn);
  const isAdded = useAddedStarters(organizationId);
  const [stage, setStage] = useState<Stage>("kinds");
  const [kinds, setKinds] = useState<string[] | null>(null);
  const [apps, setApps] = useState<PostingAppId[] | null>(null);
  // Nothing is picked until they tick it.
  const [picked, setPicked] = useState<string[]>([]);
  const [made, setMade] = useState<Made[]>([]);
  const [busy, setBusy] = useState(false);

  if (saved === undefined) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }
  // What this visit has picked, starting from what was saved before.
  const pickedKinds = kinds ?? saved.kinds;
  const pickedApps = apps ?? (saved.apps as PostingAppId[]);
  const suggested = suggestedStarters(pickedKinds);
  const isOn = (starter: Starter) => picked.includes(starter.id) && !isAdded(starter);
  const chosen = suggested.filter(isOn);
  const step = stepsBefore + STAGES.indexOf(stage) + 1;

  const toggle = <T extends string>(list: T[], id: T) =>
    list.includes(id) ? list.filter((each) => each !== id) : [...list, id];

  async function saveAnswers() {
    setBusy(true);
    try {
      // A member who is not an owner or admin still gets the suggestions; the team's
      // answers are left for those who manage it.
      if (saved?.canEdit) {
        await save({ organizationId, kinds: pickedKinds, apps: pickedApps });
        if (analytics.analyticsConfigured) {
          analytics.capture("onboarding_preferences_saved", {
            content_kind_count: pickedKinds.length,
            posting_app_count: pickedApps.length,
          });
        }
      }
      setStage("turn-on");
    } catch (caught) {
      toast.error(errorMessage(caught, "Your answers could not be saved. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function switchOn() {
    setBusy(true);
    try {
      setMade(await turnOn({ organizationId, starterIds: chosen.map((starter) => starter.id) }));
      if (analytics.analyticsConfigured) {
        analytics.capture("onboarding_automations_enabled", {
          automation_count: chosen.length,
        });
      }
      setStage("upload");
    } catch (caught) {
      toast.error(errorMessage(caught, "The automations could not be added. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <p className="text-muted-foreground text-sm">
        Step {step} of {stepsTotal}
      </p>

      {stage === "kinds" && (
        <>
          <Heading title="What Do You Make?">
            Pick everything that fits. We&apos;ll suggest ready-made automations made for it on each
            video you upload, ready to run with one press.
          </Heading>
          <div role="group" aria-label="What you make" className="grid gap-2 sm:grid-cols-2">
            {CONTENT_KINDS.map((kind) => {
              const Icon = KIND_ICONS[kind.id] ?? Presentation;
              const on = pickedKinds.includes(kind.id);
              return (
                <button
                  key={kind.id}
                  type="button"
                  aria-pressed={on}
                  className={tile}
                  onClick={() => setKinds(toggle(pickedKinds, kind.id))}
                >
                  <span
                    className={cn(
                      "grid size-10 shrink-0 place-items-center rounded-lg transition-colors",
                      on ? "bg-primary text-primary-foreground" : "bg-background",
                    )}
                  >
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="grid flex-1 gap-0.5">
                    <span className="text-sm font-medium">{kind.label}</span>
                    <span className="text-muted-foreground text-sm">{kind.detail}</span>
                  </span>
                  <Picked on={on} />
                </button>
              );
            })}
          </div>
          <div className="flex justify-end">
            <Button disabled={pickedKinds.length === 0} onClick={() => setStage("apps")}>
              Continue
              <ArrowRight />
            </Button>
          </div>
        </>
      )}

      {stage === "apps" && (
        <>
          <Heading title="Where do you post?">
            Clips are made to fit the first one you pick, and the agent makes clips for these when
            you ask it. Nothing is posted for you. You can change this later in Settings, under
            Agent.
          </Heading>
          <div
            role="group"
            aria-label="Where you post"
            className="grid grid-cols-2 gap-2 sm:grid-cols-3"
          >
            {POSTING_APPS.map((app) => (
              <button
                key={app.id}
                type="button"
                aria-pressed={pickedApps.includes(app.id)}
                className={tile}
                onClick={() => setApps(toggle(pickedApps, app.id))}
              >
                <PostingAppLogo app={app.id} />
                <span className="flex-1 text-sm font-medium">{app.label}</span>
                <Picked on={pickedApps.includes(app.id)} />
              </button>
            ))}
          </div>
          <div className="flex justify-between gap-3">
            <Button variant="ghost" onClick={() => setStage("kinds")}>
              Back
            </Button>
            <Button disabled={busy} onClick={saveAnswers}>
              {pickedApps.length === 0 ? "Continue without one" : "Continue"}
              <ArrowRight />
            </Button>
          </div>
        </>
      )}

      {stage === "turn-on" && (
        <>
          <Heading title="Suggest these on your uploads">
            Picked for what you make. Tick any you want. None of them starts by itself: each shows
            on your uploads, ready to run with one press, and is counted on Home as offered on
            uploads.
          </Heading>
          <ul className="grid gap-2" aria-label="Ready-made automations for you">
            {suggested.map((starter) => (
              <li key={starter.id}>
                <SuggestedRow
                  starter={starter}
                  on={isOn(starter)}
                  added={isAdded(starter)}
                  onToggle={() => setPicked(toggle(picked, starter.id))}
                />
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground text-sm">
            These are picked for what you make.{" "}
            <Link href="/automations/new" className="text-foreground underline underline-offset-4">
              See all {STARTERS.length} ready-made automations
            </Link>
            , any of which you can switch on later.
          </p>
          <div className="flex justify-between gap-3">
            <Button variant="ghost" onClick={() => setStage("apps")}>
              Back
            </Button>
            <Button
              disabled={busy}
              onClick={chosen.length > 0 ? switchOn : () => setStage("upload")}
            >
              {chosen.length === 0
                ? "Continue without these"
                : chosen.length === 1
                  ? "Add 1 automation"
                  : `Add ${chosen.length} automations`}
              <ArrowRight />
            </Button>
          </div>
        </>
      )}

      {stage === "upload" &&
        (hasToolkit ? (
          <FirstUpload
            organizationId={organizationId}
            made={made}
            meetings={recordsMeetings(pickedKinds)}
            onFinish={onFinish}
          />
        ) : (
          <ToolkitNext made={made} onFinish={onFinish} />
        ))}
    </div>
  );
}

/**
 * Whether the team already has a ready-made: ones added on an earlier time through setting up
 * show ticked, not offered again.
 */
function useAddedStarters(organizationId: string) {
  const automations = useQuery(api.automations.automations.list, { organizationId });
  const have = new Set((automations ?? []).map((automation) => starterOf(automation)));
  return (starter: Starter) => have.has(starter.id);
}
