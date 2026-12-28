"use client";

import "@xyflow/react/style.css";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { type AutomationDraft } from "@takewon/automation-core";
import { ReactFlowProvider } from "@xyflow/react";
import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";

import Link from "next/link";
import { type CSSProperties } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent } from "@/components/ui/tabs";

import { cn } from "@/lib/utils";

import { ChainView } from "./chain-view";

import { DraftBar } from "./draft-bar";

import { RunDialog } from "./run-dialog";
import { RunsList } from "./runs-list";
import { VersionsPanel } from "./versions-panel";

import { type Loaded, useAutomationEditor } from "./use-automation-editor";
import { EditorCanvas } from "./editor-canvas";
import { EditorTools } from "./editor-tools";
import { SelectedPanel } from "./selected-panel";
import { StepPalette } from "./step-palette";
import { EditorHeader } from "./editor-header";
import { LeaveDialog } from "./leave-dialog";
import { useLeaveGuard } from "./use-leave-guard";

export function AutomationEditor({ automationId }: { automationId: Id<"automations"> }) {
  const automation = useQuery(api.automations.automations.get, { automationId });
  if (automation === undefined) return <EditorSkeleton />;
  if (automation === null) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl bg-surface p-6">
        <p className="text-muted-foreground text-sm">This automation no longer exists.</p>
        <Button asChild size="sm" variant="outline">
          <Link href="/automations" transitionTypes={["nav-back"]}>
            Back to automations
          </Link>
        </Button>
      </div>
    );
  }
  return (
    <ReactFlowProvider>
      <Editor key={automation._id} automation={automation} />
    </ReactFlowProvider>
  );
}

/** The editor's own shape in grey, so the real editor arrives in place instead of over a blob. */
function EditorSkeleton() {
  return (
    <>
      <div className="flex items-center gap-3" aria-hidden="true">
        <Skeleton className="-ml-2 size-9 rounded-md" />
        <Skeleton className="h-9 w-full max-w-xs rounded-md" />
        <Skeleton className="ml-auto h-9 w-72 max-w-[40%] rounded-md" />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-9 w-56 rounded-lg" />
        <div className="bg-surface flex min-h-[28rem] flex-col gap-1.5 rounded-xl p-2 lg:flex-[1_1_0px]">
          <div className="flex h-8 items-center gap-2">
            <Skeleton className="h-7 w-24 rounded-md" />
            <Skeleton className="h-7 w-24 rounded-md" />
          </div>
          <div className="bg-background flex-1 rounded-lg" />
        </div>
      </div>
    </>
  );
}

function Editor({ automation }: { automation: Loaded }) {
  const editor = useAutomationEditor(automation);
  const { selected, searchRef, canvasRef, movingRef } = editor;
  const router = useRouter();
  // Leaving with unsaved changes asks first, instead of dropping them.
  const leave = useLeaveGuard(editor.dirty);
  const goTo = (href: string) => {
    leave.stay();
    router.push(href);
  };

  return (
    <>
      {/* One slim row: back, the name, the views, and what applies to the whole
        automation. Editing tools (adding steps, undo, export, zoom) sit on the canvas's own
        bar, the way n8n and Figma keep them with the thing they change. */}
      <Tabs value={editor.tab} onValueChange={editor.setTab} className="reveal min-h-0 flex-1">
        <EditorHeader
          name={editor.name}
          onName={editor.setName}
          chainSize={editor.chainSize}
          enabled={automation.enabled}
          busy={editor.busy}
          dirty={editor.dirty}
          drafting={editor.drafting}
          hasDraft={editor.hasDraft}
          onToggle={editor.onToggle}
          onSave={editor.onSave}
          onRunOpen={() => editor.setRunOpen(true)}
        />

        {editor.draftShown && (
          <DraftBar
            enabled={automation.enabled}
            live={editor.live ?? (JSON.parse(editor.savedJson) as AutomationDraft)}
            draft={editor.draft}
            busy={editor.busy}
            restoredFrom={automation.restoredFrom}
            onPublish={editor.onPublish}
            onDiscard={editor.onDiscard}
          />
        )}

        <TabsContent value="editor" className="flex min-h-0 flex-col">
          <div
            className={cn(
              "grid overflow-hidden rounded-xl bg-surface lg:min-h-[28rem] lg:flex-[1_1_0px]",
              // Three columns that are always there: the list of steps, the canvas and a
              // step's settings. A side column opens by growing from nothing, so the canvas
              // makes room for it instead of anything being drawn over the steps.
              "lg:grid-cols-[var(--palette-width)_minmax(0,1fr)_var(--panel-width)] lg:grid-rows-[minmax(0,1fr)]",
              "motion-safe:transition-[grid-template-columns] motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.16,1,0.3,1)]",
            )}
            style={
              {
                "--palette-width": editor.paletteOpen ? "18rem" : "0rem",
                "--panel-width": selected ? "22rem" : "0rem",
              } as CSSProperties
            }
          >
            <aside
              className={cn(
                "min-h-0 overflow-hidden lg:col-start-1 lg:row-start-1",
                editor.paletteOpen ? "" : "hidden lg:block",
              )}
              aria-label="Steps you can add"
              aria-hidden={!editor.paletteOpen}
              inert={!editor.paletteOpen}
            >
              {/* A fixed width, so the list slides into view instead of reflowing. */}
              <StepPalette
                searchRef={searchRef}
                search={editor.search}
                onSearch={editor.setSearch}
                onClose={() => editor.setPaletteOpen(false)}
                onAddTrigger={() => {
                  editor.setPaletteOpen(false);
                  editor.setSearch("");
                  editor.addTriggerHere();
                }}
                onAddNode={editor.addNode}
              />
            </aside>

            <div data-canvas-cell className="flex min-h-0 flex-col lg:col-start-2 lg:row-start-1">
              <EditorTools editor={editor} automation={automation} canvasRef={canvasRef} />
              <EditorCanvas editor={editor} canvasRef={canvasRef} movingRef={movingRef} />
            </div>

            {selected && (
              <SelectedPanel
                key={selected.id}
                editor={editor}
                automation={automation}
                selected={selected}
              />
            )}
          </div>
        </TabsContent>

        <TabsContent value="chain" className="flex min-h-0 flex-col">
          <ChainView automationId={automation._id} />
        </TabsContent>

        <TabsContent value="runs">
          <RunsList automationId={automation._id} />
        </TabsContent>

        <TabsContent value="versions" className="flex min-h-0 flex-col">
          <VersionsPanel
            automationId={automation._id}
            // Unsaved work goes, as when a draft is discarded. Undo brings it back.
            beforeRestore={() => {
              if (editor.dirty) editor.show(JSON.parse(editor.savedJson) as AutomationDraft);
            }}
            onRestored={() => editor.setTab("editor")}
          />
        </TabsContent>
      </Tabs>

      <LeaveDialog
        open={leave.leavingTo !== null}
        drafting={editor.drafting}
        busy={editor.busy}
        onStay={leave.stay}
        onDiscard={() => leave.leavingTo && goTo(leave.leavingTo)}
        onSave={() => {
          const to = leave.leavingTo;
          if (to) void editor.onSaveThen(() => goTo(to));
        }}
      />

      <RunDialog
        open={editor.runOpen}
        onOpenChange={editor.setRunOpen}
        startsOnUpload={editor.startsOnUpload}
        start={editor.onRun}
        {...editor.runChoice}
        onUploadedOnly={() => {
          editor.setRunOpen(false);
          editor.setTab("runs");
          toast.success("Uploaded. The run starts in a moment.");
        }}
      />
    </>
  );
}
