"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { PickList } from "@/components/ui/pick-list";

const ME = "me";
const SOMEONE = "someone";

/**
 * Who an automation works for, and so whose brand kit its runs use: the team, you ("Brand:
 * Me", your own kit over the team's), or one of its clients, whose runs also deliver to its
 * folder. Saved at once, apart from the canvas's own Save. Nothing shows on a team of one
 * with no clients, where the team's kit is the only one.
 */
export function ClientPicker({
  automationId,
  clientId,
  brandUserId,
}: {
  automationId: Id<"automations">;
  clientId: Id<"clients"> | null;
  brandUserId: string | null;
}) {
  const team = useActiveTeam();
  const clients = useQuery(api.team.clients.list, { organizationId: team.id });
  const picker = useQuery(api.style.brandKits.picker, { organizationId: team.id });
  const setFor = useMutation(api.team.clients.setForAutomation);
  if (!clients || !picker) return null;
  if (clients.length === 0 && !picker.canUseMine && !brandUserId) return null;

  const someoneElse = brandUserId && brandUserId !== picker.you ? brandUserId : null;
  const theirName = someoneElse
    ? (picker.people.find((person) => person.userId === someoneElse)?.name ?? "Someone")
    : null;
  const value = clientId ?? (brandUserId ? (someoneElse ? SOMEONE : ME) : "");

  async function onChange(next: string) {
    if (next === SOMEONE) return;
    try {
      await setFor({
        automationId,
        clientId: next && next !== ME ? (next as Id<"clients">) : null,
        ...(next === ME ? { me: true } : {}),
      });
    } catch (caught) {
      toast.error(errorMessage(caught, "That could not be changed."));
    }
  }

  return (
    <label
      className="text-muted-foreground flex items-center gap-2 text-sm"
      data-tour-step-id="tour-editor-client"
    >
      For
      <PickList
        aria-label="Who it's for"
        size="sm"
        className="text-foreground max-w-44"
        value={value}
        onChange={(next) => void onChange(next)}
        options={[
          { value: "", label: "Your team" },
          ...(picker.canUseMine ? [{ value: ME, label: "Me, in my brand kit" }] : []),
          ...(theirName ? [{ value: SOMEONE, label: `${theirName}, in their kit` }] : []),
          ...clients.map((client) => ({ value: client._id, label: client.name })),
        ]}
      />
    </label>
  );
}
