"use client";

import { api } from "@convex/_generated/api";
import { hasUploadRule, nameWords, type UploadFrom } from "@takewon/automation-core";
import { useQuery } from "convex/react";
import Link from "next/link";
import { useState } from "react";

import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PickList } from "@/components/ui/pick-list";
import type { Trigger } from "@/lib/automations";
import { useActiveTeam } from "@/lib/team-context";

type UploadTrigger = Extract<Trigger, { kind: "upload" }>;

const FROM_OPTIONS: { value: "" | UploadFrom; label: string }[] = [
  { value: "", label: "Any place" },
  { value: "zoom", label: "Zoom" },
  { value: "microsoft", label: "Microsoft Teams" },
  { value: "google_meet", label: "Google Meet" },
  { value: "google_drive", label: "Google Drive" },
  { value: "dropbox", label: "Dropbox" },
  { value: "onedrive", label: "OneDrive" },
  { value: "here", label: "This computer, a link or a chat app" },
];

/**
 * Which uploads an upload trigger takes: from one place, and with one of a few words in the
 * file name. With neither, it takes every upload of its kind, and other live automations
 * that do the same are named, so a coaching call and a course lesson can go their own ways.
 */
export function UploadRules({
  trigger,
  onChange,
  automationId,
}: {
  trigger: UploadTrigger;
  onChange: (trigger: Trigger) => void;
  automationId: string;
}) {
  // The words as typed, so a comma can be typed before the next word.
  const [typed, setTyped] = useState((trigger.nameHas ?? []).join(", "));
  return (
    <>
      <Field>
        <FieldLabel htmlFor="upload-from">Only uploads from</FieldLabel>
        <PickList
          id="upload-from"
          value={trigger.from ?? ""}
          onChange={(from) => {
            const next = { ...trigger };
            if (from) next.from = from as UploadFrom;
            else delete next.from;
            onChange(next);
          }}
          options={FROM_OPTIONS}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="upload-name-has">Only file names with</FieldLabel>
        <Input
          id="upload-name-has"
          placeholder="call, coaching"
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            const words = nameWords(event.target.value);
            const next = { ...trigger };
            if (words.length > 0) next.nameHas = words;
            else delete next.nameHas;
            onChange(next);
          }}
        />
        <FieldDescription>
          Optional. Words with commas between them, in any case: a file whose name holds one of them
          starts it. Leave both empty for every upload.
        </FieldDescription>
      </Field>
      {!trigger.ask && <SharedUploads trigger={trigger} automationId={automationId} />}
    </>
  );
}

/** The team's other live automations that take every upload this trigger can take too. */
function SharedUploads({
  trigger,
  automationId,
}: {
  trigger: UploadTrigger;
  automationId: string;
}) {
  const team = useActiveTeam();
  const live = useQuery(api.automations.automations.runOnUpload, { organizationId: team.id });
  const others = (live ?? []).filter(
    (other) =>
      other._id !== automationId &&
      other.everyUpload &&
      (trigger.fileType === "any" ||
        other.fileTypes.some((type) => type === "any" || type === trigger.fileType)),
  );
  if (others.length === 0) return null;
  const ruled = hasUploadRule(trigger);
  return (
    <section aria-label="Other automations on these uploads" className="grid gap-1 text-sm">
      <p className="font-medium">
        {others.length === 1
          ? "Another automation runs on every upload"
          : `${others.length} other automations run on every upload`}
      </p>
      <p className="text-muted-foreground">
        {ruled
          ? "The uploads this one takes go through them too. To keep, say, course lessons out of a coaching automation, give it a rule as well."
          : "Both would run on the same files. To tell, say, a coaching call from a course lesson, pick where this one's uploads come from or words in their names."}
      </p>
      <ul className="grid gap-0.5">
        {others.map((other) => (
          <li key={other._id}>
            <Link
              href={`/automations/${other._id}`}
              className="underline underline-offset-4"
              aria-label={`Change ${other.name}`}
            >
              {other.name}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
