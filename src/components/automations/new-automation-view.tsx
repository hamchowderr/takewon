"use client";

import { api } from "@convex/_generated/api";
import { STARTERS, suggestedStarters } from "@takewon/automation-core";
import { useQuery } from "convex/react";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { StartPageTour } from "@/components/tours/page-tour";
import { useActiveTeam } from "@/lib/team-context";

import { TemplateGallery } from "./template-gallery";
import { useCreateAutomation } from "./use-create-automation";

/**
 * Starting an automation: every template on a page of its own, rather than squeezed into a
 * window over the list. Picking one shows what it does; using it makes the automation and
 * opens it on the canvas.
 */
export function NewAutomationView() {
  const team = useActiveTeam();
  const goals = useQuery(api.storyboards.contentGoals.get, { organizationId: team.id });
  // ?template= opens that ready-made's preview, as the Automations page links to it.
  const templateId = useSearchParams().get("template");
  const initial = STARTERS.find((starter) => starter.id === templateId);
  const { pending, onCreate } = useCreateAutomation("replace");
  const [previewing, setPreviewing] = useState(initial !== undefined);

  return (
    <>
      <div className="flex items-center gap-3">
        <Button asChild variant="ghost" size="icon" className="-ml-2">
          <Link href="/automations" transitionTypes={["nav-back"]}>
            <ArrowLeft />
            <span className="sr-only">Back to automations</span>
          </Link>
        </Button>
        <div className="grid flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">New automation</h1>
          <p className="text-muted-foreground text-sm">
            Pick a template to see what it does, name it, then open it on the canvas.
          </p>
        </div>
      </div>
      {/* No tour starts over a preview, or over a page on its way out. */}
      <StartPageTour tourId="new-automation" ready={!pending && !previewing} />
      <TemplateGallery
        disabled={pending}
        suggested={suggestedStarters(goals?.kinds ?? [])}
        initial={initial}
        onPreview={setPreviewing}
        onCreate={onCreate}
      />
    </>
  );
}
