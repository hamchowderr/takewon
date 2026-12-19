"use client";

import { api } from "@convex/_generated/api";
import { EDIT_STRENGTHS, type EditStrength, STRENGTH_LABELS } from "@takewon/automation-core";
import type { StyleEntry } from "@takewon/style-library";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";

import { groupedStyles } from "@/components/automations/edit-style-settings";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

const NONE = "none";
const STRENGTH_OPTIONS = EDIT_STRENGTHS.map((value) => ({ value, label: STRENGTH_LABELS[value] }));

/** Sets the team's default edit style, saying what went wrong if it could not. */
function useSetDefault() {
  const team = useActiveTeam();
  const set = useMutation(api.style.editStyleDefault.set);
  return async (style: string | null, strength: EditStrength, done: string) => {
    try {
      await set({ organizationId: team.id, style, strength });
      toast.success(done);
    } catch (caught) {
      toast.error(errorMessage(caught, "The default could not be saved. Try again."));
    }
  };
}

/**
 * The team's default edit style, at the top of the Edit Styles tab: the style an Edit In A
 * Style step uses when it picks none. Owners and admins change it; everyone else sees it.
 */
export function TeamEditStyle({ styles }: { styles: StyleEntry[] }) {
  const team = useActiveTeam();
  const current = useQuery(api.style.editStyleDefault.get, { organizationId: team.id });
  const setDefault = useSetDefault();
  if (current === undefined) return null;
  const picked = current.style;
  const strength = picked?.strength ?? "normal";
  const approved = styles.filter((entry) => entry.status === "approved");

  return (
    <section
      aria-label="Your team's default"
      className="flex flex-col gap-3 rounded-xl bg-surface p-4 lg:flex-row lg:items-center lg:gap-4"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 className="text-sm font-medium">Your team&apos;s default</h2>
        <p className="text-muted-foreground text-sm text-pretty">
          {picked
            ? `An Edit In A Style step that picks no style uses ${picked.name}, ${STRENGTH_LABELS[strength]}.`
            : "Pick the style an Edit In A Style step uses when it picks none."}
          {!current.canEdit && " Owners and admins can change it."}
        </p>
      </div>
      {current.canEdit && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Select
            value={picked?.id ?? NONE}
            onValueChange={(value) =>
              setDefault(
                value === NONE ? null : value,
                strength,
                value === NONE ? "The team has no default style now." : "Default style saved.",
              )
            }
          >
            <SelectTrigger aria-label="Default style" className="w-full sm:w-56">
              <SelectValue placeholder="No default">{picked?.name ?? "No default"}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>No default</SelectItem>
              <SelectSeparator />
              {groupedStyles(approved).map(({ group, entries }) => (
                <SelectGroup key={group}>
                  <SelectLabel>{group}</SelectLabel>
                  {entries.map((entry) => (
                    <SelectItem key={entry.id} value={entry.id}>
                      {entry.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
          {picked && (
            <Segmented<EditStrength>
              aria-label="Default strength"
              className="sm:w-64"
              value={strength}
              onValueChange={(value) => setDefault(picked.id, value, "Default strength saved.")}
              options={STRENGTH_OPTIONS}
            />
          )}
        </div>
      )}
    </section>
  );
}

/** On an edit style's own page: whether it is the team's default, and a way to make it so. */
export function MakeDefault({ entry }: { entry: StyleEntry }) {
  const team = useActiveTeam();
  const current = useQuery(api.style.editStyleDefault.get, { organizationId: team.id });
  const setDefault = useSetDefault();
  if (current === undefined || entry.status !== "approved") return null;
  if (current.style?.id === entry.id) {
    return (
      <p className="text-muted-foreground text-sm">
        Your team&apos;s default, {STRENGTH_LABELS[current.style.strength]}. An Edit In A Style step
        that picks no style uses it.
      </p>
    );
  }
  if (!current.canEdit) return null;
  return (
    <div>
      <Button
        variant="secondary"
        onClick={() =>
          setDefault(entry.id, "normal", `${entry.name} is your team's default style now.`)
        }
      >
        Make it the team&apos;s default
      </Button>
    </div>
  );
}

/** The id of the team's default edit style, for marking its card; null when none. */
export function useTeamEditStyleId(): string | null {
  const team = useActiveTeam();
  const current = useQuery(api.style.editStyleDefault.get, { organizationId: team.id });
  return current?.style?.id ?? null;
}
