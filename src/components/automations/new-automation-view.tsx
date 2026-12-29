"use client";

import { api } from "@convex/_generated/api";
import { type Starter, STARTERS, suggestedStarters } from "@takewon/automation-core";
import { useMutation, useQuery } from "convex/react";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { StartPageTour } from "@/components/tours/page-tour";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import { TemplateGallery } from "./template-gallery";

/**
 * Starting an automation: every template on a page of its own, rather than squeezed into a
 * window over the list. Picking one shows what it does; using it makes the automation and
 * opens it on the canvas.
 */
export function NewAutomationView() {
  const team = useActiveTeam();
  const router = useRouter();
  const create = useMutation(api.automations.automations.create);
  const goals = useQuery(api.storyboards.contentGoals.get, { organizationId: team.id });
  // ?template= opens that ready-made's preview, as the Automations page links to it.
  const templateId = useSearchParams().get("template");
  const initial = STARTERS.find((starter) => starter.id === templateId);
  const [pending, setPending] = useState(false);
  const [previewing, setPreviewing] = useState(initial !== undefined);

  async function onCreate(starter: Starter | null, name: string) {
    setPending(true);
    try {
      const id = await create({
        organizationId: team.id,
        name,
        starterId: starter?.id,
      });
      router.replace(`/automations/${id}`, { transitionTypes: ["nav-forward"] });
    } catch (caught) {
      toast.error(errorMessage(caught, "The automation could not be created. Try again."));
      setPending(false);
    }
  }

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
