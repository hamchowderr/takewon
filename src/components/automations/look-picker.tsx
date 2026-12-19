"use client";

import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { Palette, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AddLutLook } from "@/components/looks/add-lut";
import { CopyLookFromVideo, useLooks } from "@/components/looks/look-study";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { BUILTIN_LOOKS_KITS } from "@takewon/style-library";

/** The step's setting that names the look. */
export const LOOK_SETTING = "look";
const FIRST = "__first__";

/**
 * Which saved look the Match A Saved Look step uses, picked from the team's looks by name,
 * or one of Takewon's looks kits. Left on the first, a look added or renamed later needs
 * nothing changed here. A new look is copied from a video right here, and the step then
 * uses it.
 */
export function LookPicker({
  nodeId,
  input,
  onChange,
}: {
  nodeId: string;
  input: Record<string, unknown>;
  onChange: (input: Record<string, unknown>) => void;
}) {
  const team = useActiveTeam();
  const shown = useLooks();
  const remove = useMutation(api.style.looks.remove);
  const [copying, setCopying] = useState(false);
  const [addingLut, setAddingLut] = useState(false);
  const id = `node-${nodeId}-look`;
  if (!shown) return null;
  const { looks } = shown;
  const named = typeof input[LOOK_SETTING] === "string" ? (input[LOOK_SETTING] as string) : "";
  const same = (name: string) => name.toLowerCase() === named.trim().toLowerCase();
  const picked = looks.find((look) => same(look.name));
  const kit = picked ? undefined : BUILTIN_LOOKS_KITS.find((one) => same(one.name));
  const { [LOOK_SETTING]: _old, ...rest } = input;
  const use = (name: string) => {
    setCopying(false);
    setAddingLut(false);
    onChange({ ...rest, [LOOK_SETTING]: name });
  };

  const shownLook = picked ?? (named || kit ? null : looks[0]);
  const value = picked?.name ?? kit?.name ?? (named ? named : looks.length ? FIRST : "");
  // With no looks saved and none picked, copying one is the first thing offered.
  const copyOpen =
    !addingLut && (Boolean(shown.study) || copying || (looks.length === 0 && !named));
  return (
    <div className="flex flex-col gap-4">
      <Field>
        <FieldLabel htmlFor={id}>Look</FieldLabel>
        <Select
          value={value}
          onValueChange={(next) =>
            onChange(next === FIRST ? rest : { ...rest, [LOOK_SETTING]: next })
          }
        >
          <SelectTrigger id={id} className="w-full">
            <SelectValue placeholder="Pick a look" />
          </SelectTrigger>
          <SelectContent>
            {looks.length > 0 && (
              <SelectGroup>
                <SelectLabel>Your looks</SelectLabel>
                <SelectItem value={FIRST}>{`Your first look (${looks[0].name})`}</SelectItem>
                {looks.map((look) => (
                  <SelectItem key={look._id} value={look.name}>
                    {look.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            )}
            <SelectGroup>
              <SelectLabel>takewon looks</SelectLabel>
              {BUILTIN_LOOKS_KITS.filter(
                (one) => !looks.some((look) => look.name.toLowerCase() === one.name.toLowerCase()),
              ).map((one) => (
                <SelectItem key={one.id} value={one.name}>
                  {one.name}
                </SelectItem>
              ))}
            </SelectGroup>
            {named && !picked && !kit && (
              <SelectItem value={named}>{`${named} (removed)`}</SelectItem>
            )}
          </SelectContent>
        </Select>
        <p className="text-muted-foreground text-xs text-pretty">
          {shownLook ? (
            <>
              {shownLook.summary}. {shownLook.lut ? "Made from" : "Copied from"}{" "}
              {shownLook.sourceName}.
              {shownLook.captionStyle &&
                ` Its captions are the caption style "${shownLook.captionStyle}": pick it in a captions step after this one.`}
            </>
          ) : kit ? (
            `${kit.summary} Pick the shape to make below, or leave it to keep vertical.`
          ) : named ? (
            `There is no look called "${named}" any more, so this step will stop. Pick another.`
          ) : (
            "Your team has no saved looks yet. Pick one of takewon's, or copy one from a video you like."
          )}
        </p>
      </Field>
      {addingLut ? (
        <AddLutLook onSaved={use} onCancel={() => setAddingLut(false)} />
      ) : copyOpen ? (
        <div className="flex flex-col gap-2" data-look-copy>
          <CopyLookFromVideo shown={shown} onSaved={use} />
          <div className="flex flex-wrap gap-2">
            {copying && !shown.study && (
              <Button variant="ghost" size="sm" onClick={() => setCopying(false)}>
                Cancel
              </Button>
            )}
            {/* A study being worked on or waiting to be saved comes first; a failed one doesn't. */}
            {shown.canEdit && (!shown.study || shown.study.status === "failed") && (
              <Button variant="ghost" size="sm" onClick={() => setAddingLut(true)}>
                <Palette />
                Add your own LUT
              </Button>
            )}
          </div>
        </div>
      ) : (
        shown.canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => setCopying(true)}>
              <Plus />
              Copy a new look from a video
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setAddingLut(true)}>
              <Palette />
              Add your own LUT
            </Button>
            {shownLook && (
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  try {
                    await remove({ organizationId: team.id, lookId: shownLook._id });
                    toast.success(`Removed "${shownLook.name}"`);
                  } catch (caught) {
                    toast.error(errorMessage(caught, "The look could not be removed."));
                  }
                }}
              >
                {`Remove "${shownLook.name}"`}
              </Button>
            )}
          </div>
        )
      )}
    </div>
  );
}
