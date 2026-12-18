"use client";

import { api } from "@convex/_generated/api";
import { EDIT_STRENGTHS, type EditStrength, STRENGTH_LABELS } from "@takewon/automation-core";
import { BUILTIN_EDIT_STYLES } from "@takewon/style-library";
import { useQuery } from "convex/react";

import { groupedStyles } from "@/components/automations/edit-style-settings";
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

export type UploadStyle = { id: string; strength: EditStrength } | null;

const TEAM = "team";
const STRENGTH_OPTIONS = EDIT_STRENGTHS.map((value) => ({ value, label: STRENGTH_LABELS[value] }));

/**
 * The edit style for the files sent now: an Edit In A Style step that picks no style uses
 * it ahead of the team's default (convex/lib/editStyles.ts). A style the step picks wins.
 */
export function UploadEditStyle({
  organizationId,
  value,
  onChange,
}: {
  organizationId: string;
  value: UploadStyle;
  onChange: (value: UploadStyle) => void;
}) {
  const library = useQuery(api.style.styleLibrary.list, { organizationId });
  const teamDefault = useQuery(api.style.editStyleDefault.get, { organizationId })?.style ?? null;
  const styles = (library?.entries ?? BUILTIN_EDIT_STYLES).filter(
    (entry) => entry.kind === "edit_style" && entry.status === "approved",
  );
  const picked = value ? styles.find((entry) => entry.id === value.id) : undefined;
  const fallback = teamDefault ? `Your team's default, ${teamDefault.name}` : "Your team's default";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <span id="upload-edit-style" className="text-sm font-medium">
          Edit style
        </span>
        <p className="text-muted-foreground text-sm text-pretty">
          {teamDefault
            ? "An Edit In A Style step that picks no style uses this for the files you send now."
            : "An Edit In A Style step that picks no style uses this for the files you send now. Your team has no default style."}
        </p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Select
          value={picked ? picked.id : TEAM}
          onValueChange={(id) =>
            onChange(id === TEAM ? null : { id, strength: value?.strength ?? "normal" })
          }
        >
          <SelectTrigger aria-labelledby="upload-edit-style" className="w-full sm:w-64">
            <SelectValue>{picked?.name ?? fallback}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TEAM}>{fallback}</SelectItem>
            <SelectSeparator />
            {groupedStyles(styles).map(({ group, entries }) => (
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
        {picked && value && (
          <Segmented<EditStrength>
            aria-label="Edit style strength"
            className="sm:w-64"
            value={value.strength}
            onValueChange={(strength) => onChange({ id: value.id, strength })}
            options={STRENGTH_OPTIONS}
          />
        )}
      </div>
    </div>
  );
}
