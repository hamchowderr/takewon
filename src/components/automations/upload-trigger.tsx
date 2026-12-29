"use client";

import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import type { Trigger } from "@/lib/automations";

import { UploadRules } from "./upload-rules";
import { UploadSources } from "./upload-sources";

type UploadTrigger = Extract<Trigger, { kind: "upload" }>;

/**
 * An upload trigger's own settings: run by itself or ask, how long, which uploads, and
 * where files come from.
 */
export function UploadTriggerFields({
  trigger,
  onChange,
  automationId,
}: {
  trigger: UploadTrigger;
  onChange: (trigger: Trigger) => void;
  automationId: string;
}) {
  return (
    <>
      <Field>
        <FieldLabel id="trigger-upload-mode">On each upload</FieldLabel>
        <Segmented
          aria-labelledby="trigger-upload-mode"
          value={trigger.ask ? "ask" : "auto"}
          onValueChange={(mode) => {
            const next = { ...trigger };
            if (mode === "ask") next.ask = true;
            else delete next.ask;
            onChange(next);
          }}
          options={[
            { value: "auto", label: "Run by itself" },
            { value: "ask", label: "Ask me each time" },
          ]}
        />
        <FieldDescription>
          {trigger.ask
            ? "It never runs by itself. Each matching upload shows it on the file's page, ready to run with one press."
            : "It runs on every matching upload. You can untick it for one upload under On this upload."}
        </FieldDescription>
      </Field>
      {trigger.fileType !== "image" && (
        <Field>
          <FieldLabel>Only files of this length</FieldLabel>
          <div className="flex items-center gap-2">
            {(["minSeconds", "maxSeconds"] as const).map((key) => (
              <Input
                key={key}
                type="number"
                inputMode="decimal"
                min={0}
                aria-label={key === "minSeconds" ? "Shortest, in seconds" : "Longest, in seconds"}
                placeholder={key === "minSeconds" ? "Shortest" : "Longest"}
                value={trigger[key] ?? ""}
                onChange={(event) => {
                  const typed = event.target.value === "" ? undefined : Number(event.target.value);
                  const next = { ...trigger };
                  if (typed !== undefined && Number.isFinite(typed) && typed >= 0) {
                    next[key] = typed;
                  } else delete next[key];
                  onChange(next);
                }}
              />
            ))}
            <span className="text-muted-foreground shrink-0 text-sm">seconds</span>
          </div>
          <FieldDescription>
            Optional. Each upload&apos;s length is read from the file, so a short-clip automation
            can skip long recordings. Leave both empty for any length.
          </FieldDescription>
        </Field>
      )}

      <UploadRules trigger={trigger} onChange={onChange} automationId={automationId} />
      <UploadSources />
    </>
  );
}
