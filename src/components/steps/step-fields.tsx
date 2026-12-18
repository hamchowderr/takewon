"use client";

import { api } from "@convex/_generated/api";
import { readUploadRef, uploadRef } from "@takewon/automation-core";
import { getStep, userInputJsonSchema } from "@takewon/step-catalog";
import { useAction, useQuery } from "convex/react";
import { FileCheck, FileX, Upload, X } from "lucide-react";
import { useMemo, useRef } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ShareLinkNote } from "@/components/steps/share-link-note";

import { Input } from "@/components/ui/input";

import { fieldLabel } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { useBrandUpload, useFileLink } from "@/lib/use-brand-upload";
import { cn } from "@/lib/utils";

export type JsonSchema = {
  type?: string;
  format?: string;
  enum?: string[];
  description?: string;
  /** A step's own name for the setting, when its field name reads badly. */
  title?: string;
  /** Plain words for each choice, when the toolkit's values read badly. */
  choiceLabels?: Record<string, string>;
  default?: string | number | boolean;
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  required?: string[];
};

export type FieldKind = "url" | "text" | "number" | "choice" | "yesno" | "json";

export function kindOf(schema: JsonSchema): FieldKind {
  if (schema.enum) return "choice";
  if (schema.type === "string") return schema.format === "uri" ? "url" : "text";
  if (schema.type === "number" || schema.type === "integer") return "number";
  if (schema.type === "boolean") return "yesno";
  return "json";
}

export const UNSET = "__unset__";
export const AUTO = "__auto__";
export const FIXED = "__fixed__";
export const BRAND = "__brand__";

/** Lets a URL field be filled from one of the team's uploads. */
export function UploadPicker({
  onPick,
  lasting = false,
  label = "Use an upload",
  ariaLabel,
}: {
  onPick: (url: string) => void;
  label?: string;
  /** What the button fills, for screen readers, when the label alone does not say. */
  ariaLabel?: string;
  /**
   * Hand back a lasting pointer to the upload instead of a link. A link stops working
   * after a week, so anything that is saved and used again later needs the pointer.
   */
  lasting?: boolean;
}) {
  const team = useActiveTeam();
  const uploads = useQuery(api.library.storage.listUploads, { organizationId: team.id });
  const linkFor = useAction(api.library.storage.linkFor);
  const ready = uploads?.filter((upload) => upload.status === "ready") ?? [];
  if (ready.length === 0) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" aria-label={ariaLabel}>
          <Upload />
          {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-72 w-72 overflow-y-auto">
        <DropdownMenuLabel>Your uploads</DropdownMenuLabel>
        {ready.map((upload) => (
          <DropdownMenuItem
            key={upload._id}
            onSelect={async () =>
              onPick(lasting ? uploadRef(upload._id) : await linkFor({ uploadId: upload._id }))
            }
          >
            <span className="truncate">{upload.fileName}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * One fixed file that is kept and used again: an address, or one of the team's uploads.
 * An upload is shown by its name and saved as a lasting pointer.
 */
export function FileChoice({
  value,
  onChange,
  label,
  id,
  disabled,
  upload,
  preview = false,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  id?: string;
  disabled?: boolean;
  /** Lets a file be sent from this computer: the kind of file to offer. */
  upload?: "image" | "audio" | "video";
  /** Shows the picture itself once one is chosen. */
  preview?: boolean;
}) {
  const team = useActiveTeam();
  const { send, busy } = useBrandUpload();
  const picker = useRef<HTMLInputElement>(null);
  const uploadId = readUploadRef(value);
  const names = useQuery(
    api.library.storage.uploadNames,
    uploadId ? { organizationId: team.id, ids: [uploadId] } : "skip",
  );
  const fileName = names?.find((name) => name.id === uploadId)?.fileName;
  const gone = uploadId !== null && names !== undefined && !fileName;
  const chosen = uploadId !== null || (preview && /^https?:\/\/\S+$/.test(value));
  if (chosen) {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-3">
          {preview && !gone && <FilePicture value={value} label={label} className="size-16" />}
          <div
            id={id}
            className={cn(
              "flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border px-3 text-sm",
              gone ? "border-destructive/30 bg-destructive/5 text-destructive" : "bg-muted/50",
            )}
          >
            {gone ? (
              <FileX className="size-4 shrink-0" aria-hidden="true" />
            ) : (
              <FileCheck className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">
              {uploadId
                ? (fileName ?? (gone ? "An upload that was removed" : "Your upload"))
                : value}
            </span>
          </div>
          {!disabled && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="shrink-0"
              onClick={() => onChange("")}
            >
              <X />
              <span className="sr-only">Clear {label}</span>
            </Button>
          )}
        </div>
        {gone && (
          <p className="text-destructive text-xs">
            This file was removed from your uploads.{" "}
            {disabled ? "A team owner or admin can pick another." : "Pick another, or clear it."}
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        id={id}
        aria-label={`${label}: address of the file`}
        type="url"
        inputMode="url"
        placeholder="https://"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
        disabled={disabled}
        className="min-w-40 flex-1"
      />
      {!disabled && upload && (
        <>
          <input
            ref={picker}
            type="file"
            accept={`${upload}/*`}
            className="sr-only"
            aria-label={`Upload ${label.toLowerCase()}`}
            tabIndex={-1}
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              const sent = file ? await send(file) : null;
              if (sent) onChange(sent);
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => picker.current?.click()}
          >
            <Upload />
            {busy ? "Uploading" : "Upload"}
          </Button>
        </>
      )}
      {!disabled && <UploadPicker lasting onPick={onChange} label="From uploads" />}
      <ShareLinkNote value={value} className="basis-full" />
    </div>
  );
}

/** The picture a saved file setting points at, such as the team's logo. */
export function FilePicture({
  value,
  label,
  className,
}: {
  value: string | undefined;
  label: string;
  className?: string;
}) {
  const link = useFileLink(value);
  return (
    <span
      className={cn(
        "bg-muted flex shrink-0 items-center justify-center overflow-hidden rounded-md border",
        className,
      )}
    >
      {link && (
        // The file sits in the team's own storage, so there is nothing for Next to resize.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={link} alt={label} className="size-full object-contain" />
      )}
    </span>
  );
}

export type StepFieldList = { name: string; schema: JsonSchema; required: boolean }[];

/** The fields of a step's form, required ones first. Null for an unknown step. */
export function useStepFields(stepId: string): StepFieldList | null {
  return useMemo(() => {
    const step = getStep(stepId);
    if (!step) return null;
    const schema = userInputJsonSchema(step) as JsonSchema;
    const required = new Set(schema.required ?? []);
    return Object.entries(schema.properties ?? {})
      .map(([name, field]) => ({ name, schema: field, required: required.has(name) }))
      .sort((a, b) => Number(b.required) - Number(a.required));
  }, [stepId]);
}

/** Turns what was typed into the values the step takes. Empty fields are left out. */
export function toInput(
  fields: StepFieldList,
  values: Record<string, string>,
): { ok: true; input: Record<string, unknown> } | { ok: false; message: string } {
  const input: Record<string, unknown> = {};
  for (const { name, schema } of fields) {
    const raw = (values[name] ?? "").trim();
    if (raw === "" || raw === UNSET) continue;
    const kind = kindOf(schema);
    if (kind === "number") input[name] = Number(raw);
    else if (kind === "yesno") input[name] = raw === "true";
    else if (kind === "json") {
      try {
        input[name] = JSON.parse(raw);
      } catch {
        return {
          ok: false,
          message: `${schema.title ?? fieldLabel(name)} could not be read. Remove it and add it again.`,
        };
      }
    } else input[name] = raw;
  }
  return { ok: true, input };
}

/** The reverse of toInput: saved values back into what the form shows. */
export function fromInput(input: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(input).map(([name, value]) => [
      name,
      typeof value === "string" ? value : JSON.stringify(value, null, 2),
    ]),
  );
}
