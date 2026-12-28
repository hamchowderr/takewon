"use client";

import { ArrowLeft, Play, Save } from "lucide-react";
import Link from "next/link";

import { StartPageTour } from "@/components/tours/page-tour";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";

/** What the Save button says: whether there is anything to save, and where it goes. */
export function saveLabel(dirty: boolean, drafting: boolean, hasDraft: boolean): string {
  if (dirty) return drafting ? "Save draft" : "Save";
  return hasDraft ? "Draft saved" : "Saved";
}

/** The editor's top row: back, the name, the tabs, the on/off switch, Save and Run now. */
export function EditorHeader({
  name,
  onName,
  chainSize,
  enabled,
  busy,
  dirty,
  drafting,
  hasDraft,
  onToggle,
  onSave,
  onRunOpen,
}: {
  name: string;
  onName: (name: string) => void;
  chainSize: number;
  enabled: boolean;
  busy: boolean;
  dirty: boolean;
  drafting: boolean;
  hasDraft: boolean;
  onToggle: (enabled: boolean) => void;
  onSave: () => void;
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
        // Enter keeps the new name, as it would in any name field.
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (dirty && !busy) onSave();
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
        <Button variant="outline" size="sm" disabled={busy || !dirty} onClick={onSave}>
          <Save />
          {saveLabel(dirty, drafting, hasDraft)}
        </Button>
        <Button size="sm" disabled={busy} data-tour-step-id="tour-editor-run" onClick={onRunOpen}>
          <Play />
          Run now
        </Button>
      </div>
    </div>
  );
}
