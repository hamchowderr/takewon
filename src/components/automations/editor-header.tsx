"use client";

import { ArrowLeft, Check, CircleAlert, LoaderCircle, Play } from "lucide-react";
import Link from "next/link";

import { StartPageTour } from "@/components/tours/page-tour";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";

import type { SaveStatus } from "./use-editor-actions";

const STATUS_WORDS: Record<SaveStatus, string> = {
  saving: "Saving…",
  saved: "Saved",
  "draft-saved": "Draft saved",
  failed: "Not saved",
};

/** Whether the changes are kept yet. Saving happens by itself; this only says how it went. */
function SaveState({ status, onRetry }: { status: SaveStatus; onRetry: () => void }) {
  return (
    <div className="flex items-center gap-1.5 text-sm">
      <span
        role="status"
        data-save-status={status}
        className={
          status === "failed"
            ? "text-destructive flex items-center gap-1.5"
            : "text-muted-foreground flex items-center gap-1.5"
        }
      >
        {status === "saving" ? (
          <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
        ) : status === "failed" ? (
          <CircleAlert className="size-4" aria-hidden="true" />
        ) : (
          <Check className="size-4" aria-hidden="true" />
        )}
        {STATUS_WORDS[status]}
      </span>
      {status === "failed" && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** The editor's top row: back, the name, the tabs, the on/off switch, saving and Run now. */
export function EditorHeader({
  name,
  onName,
  chainSize,
  enabled,
  busy,
  status,
  onToggle,
  onSaveNow,
  onRunOpen,
}: {
  name: string;
  onName: (name: string) => void;
  chainSize: number;
  enabled: boolean;
  busy: boolean;
  status: SaveStatus;
  onToggle: (enabled: boolean) => void;
  onSaveNow: () => void;
  onRunOpen: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Button asChild variant="ghost" size="icon" className="-ml-2">
        <Link href="/automations" transitionTypes={["nav-back"]}>
          <ArrowLeft />
          <span className="sr-only">Back to automations</span>
        </Link>
      </Button>
      <Input
        aria-label="Automation name"
        value={name}
        maxLength={80}
        onChange={(event) => onName(event.target.value)}
        // Enter keeps the new name straight away, as it would in any name field.
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (status !== "saved" && status !== "draft-saved") onSaveNow();
          event.currentTarget.blur();
        }}
        // On a phone the name takes the rest of the row beside the back arrow.
        className="h-9 max-w-xs text-base font-semibold pointer-coarse:h-11 max-sm:max-w-none max-sm:min-w-0 max-sm:flex-1 max-sm:basis-48"
      />
      <StartPageTour tourId="automation-editor" />
      <TabsList data-tour-step-id="tour-editor-tabs">
        <TabsTrigger value="editor">Editor</TabsTrigger>
        <TabsTrigger value="runs">Runs</TabsTrigger>
        <TabsTrigger value="versions">Versions</TabsTrigger>
        <TabsTrigger value="chain">
          Chain
          {chainSize > 1 && (
            <span className="text-muted-foreground font-normal">
              <span className="sr-only">, </span>
              {chainSize}
            </span>
          )}
        </TabsTrigger>
      </TabsList>
      <div className="ml-auto flex items-center gap-3">
        <div className="flex items-center gap-2" data-tour-step-id="tour-editor-switch">
          <Switch id="automation-on" checked={enabled} disabled={busy} onCheckedChange={onToggle} />
          <Label htmlFor="automation-on">{enabled ? "On" : "Off"}</Label>
        </div>
        <SaveState status={status} onRetry={onSaveNow} />
        <Button size="sm" disabled={busy} data-tour-step-id="tour-editor-run" onClick={onRunOpen}>
          <Play />
          Run now
        </Button>
      </div>
    </div>
  );
}
