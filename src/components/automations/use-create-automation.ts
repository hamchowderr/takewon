"use client";

import { api } from "@convex/_generated/api";
import type { Starter } from "@takewon/automation-core";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

/**
 * Makes an automation from a template (or an empty canvas when there is none) and opens it.
 * `replace` swaps the current page for the canvas, so Back skips a page that only picked it.
 */
export function useCreateAutomation(navigate: "push" | "replace") {
  const team = useActiveTeam();
  const router = useRouter();
  const create = useMutation(api.automations.automations.create);
  const [pending, setPending] = useState(false);

  async function onCreate(starter: Starter | null, name: string) {
    setPending(true);
    try {
      const id = await create({ organizationId: team.id, name, starterId: starter?.id });
      router[navigate](`/automations/${id}`, { transitionTypes: ["nav-forward"] });
    } catch (caught) {
      toast.error(errorMessage(caught, "The automation could not be created. Try again."));
      setPending(false);
    }
  }

  return { pending, setPending, onCreate };
}
