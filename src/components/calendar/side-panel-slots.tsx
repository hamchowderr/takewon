"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { CALENDAR_PLATFORMS, WEEKDAYS } from "@takewon/automation-core";
import { useMutation, useQuery } from "convex/react";
import { Plus, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PickList } from "@/components/ui/pick-list";
import { Skeleton } from "@/components/ui/skeleton";
import { myTimeZone } from "@/lib/time-zone";
import { useActiveTeam } from "@/lib/team-context";

import { PlatformMark } from "./entries";
import { attempt, type Client, ClientSelect, Field, PlatformSelect } from "./side-panel-parts";

/** The team's repeating slots, and a form to add one, like "Mondays at 10:00 for Instagram". */
export function RepeatingSlots({ clients }: { clients: Client[] }) {
  const team = useActiveTeam();
  const slots = useQuery(api.storyboards.calendar.slots, { organizationId: team.id });
  const add = useMutation(api.storyboards.calendar.addSlot);
  const remove = useMutation(api.storyboards.calendar.removeSlot);
  const [weekday, setWeekday] = useState(1);
  const [time, setTime] = useState("10:00");
  const [platform, setPlatform] = useState<string>(CALENDAR_PLATFORMS[0].id);
  const [clientId, setClientId] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    await attempt(async () => {
      const { placed } = await add({
        organizationId: team.id,
        weekday,
        time,
        timeZone: myTimeZone(),
        platform,
        ...(clientId ? { clientId: clientId as Id<"clients"> } : {}),
      });
      if (placed > 0)
        toast.info(
          placed === 1 ? "1 queued post took a time." : `${placed} queued posts took a time.`,
        );
    }, "The slot could not be added.");
    setPending(false);
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-muted-foreground text-sm">
        Times you post every week. Queued posts fill the next free one for their platform.
      </p>
      {slots === undefined ? (
        <Skeleton className="h-12 rounded-lg" />
      ) : slots.length === 0 ? (
        <p className="text-muted-foreground text-sm">No repeating slots yet.</p>
      ) : (
        <ul aria-label="Repeating slots" className="flex flex-col gap-1.5">
          {slots.map((slot) => (
            <li
              key={slot._id}
              className="bg-background flex items-center gap-2 rounded-lg p-2 text-sm shadow-xs"
            >
              <PlatformMark platform={slot.platform} className="size-4" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">
                  {WEEKDAYS[slot.weekday]}s at {slot.time}
                </span>
                <span className="text-muted-foreground truncate text-xs">
                  {[slot.client?.name, slot.timeZone.replace(/_/g, " ")]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Remove ${WEEKDAYS[slot.weekday]}s at ${slot.time}`}
                onClick={() =>
                  void attempt(() => remove({ slotId: slot._id }), "The slot could not be removed.")
                }
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold">Add A Slot</h3>
        <div className="grid grid-cols-2 gap-2">
          <Field id="slot-day" label="Day">
            <PickList
              id="slot-day"
              className="w-full"
              value={String(weekday)}
              onChange={(next) => setWeekday(Number(next))}
              options={WEEKDAYS.map((name, index) => ({ value: String(index), label: name }))}
            />
          </Field>
          <Field id="slot-time" label="Time">
            <Input
              id="slot-time"
              type="time"
              value={time}
              onChange={(event) => setTime(event.target.value)}
            />
          </Field>
        </div>
        <Field id="slot-platform" label="Where">
          <PlatformSelect id="slot-platform" value={platform} onChange={setPlatform} />
        </Field>
        {clients.length > 0 && (
          <Field id="slot-client" label="For">
            <ClientSelect
              id="slot-client"
              clients={clients}
              value={clientId}
              onChange={setClientId}
              none="Anyone"
            />
          </Field>
        )}
        <Button type="submit" size="sm" variant="outline" disabled={pending} className="self-start">
          <Plus />
          Add Slot
        </Button>
      </form>
    </div>
  );
}
