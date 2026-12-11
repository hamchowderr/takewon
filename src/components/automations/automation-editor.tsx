"use client";

import "@xyflow/react/style.css";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  type AutomationDraft,
  canRedo,
  canUndo,
  FAILURE_WAY,
  isTriggerId,
  triggersOf,
} from "@takewon/automation-core";
import {
  Background,
  MiniMap,
  type NodeChange,
  NodeChangeset,
  EdgeChangeset,
  ReactFlow,
  ReactFlowProvider,
} from "@xyflow/react";
import { useQuery } from "convex/react";
import { Download, LayoutGrid, Plus, Redo2, StickyNote, Undo2 } from "lucide-react";
import Link from "next/link";
import { type CSSProperties } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { nodeTitle } from "@/lib/automations";
import { cn } from "@/lib/utils";

import { AddAfterContext, BrandContext, type FlowNode, nodeTypes } from "./flow-nodes";
import { isNoteId, notePlace } from "./canvas-notes";
import { ChainView } from "./chain-view";
import { ClientPicker } from "./client-picker";
import { DropboxSend } from "./dropbox-send";
import { GoogleDriveSend } from "./google-drive-send";
import { OneDriveSend } from "./onedrive-send";
import { DraftBar } from "./draft-bar";
import { CanvasBar, CanvasZoom, FitOnResize } from "./canvas-bar";
import { LiveRunBadge } from "./live-run";
import { type NoteFlowNode, noteNodeTypes } from "./note-node";
import { RunDialog } from "./run-dialog";
import { RunsList } from "./runs-list";
import { VersionsPanel } from "./versions-panel";
import { TriggerPanel } from "./trigger-panel";
import { AgentPartsContext } from "./agent-parts";
import { CONNECT_RADIUS, GRID } from "./canvas-joins";
import { type Loaded, useAutomationEditor } from "./use-automation-editor";
import { StepPalette } from "./step-palette";
import { EditorHeader } from "./editor-header";
import { StepSettings } from "./step-settings";
import { FIT } from "./use-automation-editor";
import { CANVAS_LINES } from "./flow-edge";
import { edgeTypes } from "./flow-edge";
import { FIT_VIEW } from "./flow-edge";
import { InsertOnEdgeContext } from "./flow-edge";

/** Steps and the team's notes, side by side on one canvas. */
const canvasNodeTypes = { ...nodeTypes, ...noteNodeTypes };

export function AutomationEditor({ automationId }: { automationId: Id<"automations"> }) {
  const automation = useQuery(api.automations.get, { automationId });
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
              <CanvasBar>
                <Button
                  variant="outline"
                  size="sm"
                  aria-expanded={editor.paletteOpen}
                  data-tour-step-id="tour-editor-add"
                  onClick={() =>
                    editor.paletteOpen ? editor.setPaletteOpen(false) : editor.openPalette()
                  }
                >
                  <Plus />
                  {editor.joining > 1 ? `Add a step after these ${editor.joining}` : "Add step"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  data-tour-step-id="tour-editor-note"
                  onClick={(event) => {
                    const canvas = event.currentTarget
                      .closest("[data-canvas-cell]")
                      ?.querySelector("[data-testid=canvas]")
                      ?.getBoundingClientRect();
                    if (!canvas) return;
                    const middle = editor.screenToFlowPosition({
                      x: canvas.left + canvas.width / 2,
                      y: canvas.top + canvas.height / 2,
                    });
                    void editor.notes.addNote(
                      notePlace(middle, [...editor.notes.noteNodes, ...editor.nodes]),
                    );
                  }}
                >
                  <StickyNote />
                  Add note
                </Button>
                <div className="flex min-w-0 flex-1 justify-center @max-xl:order-last @max-xl:basis-full">
                  <LiveRunBadge
                    automationId={automation._id}
                    latest={editor.running.latest}
                    active={editor.running.active}
                  />
                </div>
                <ClientPicker
                  automationId={automation._id}
                  clientId={automation.clientId ?? null}
                  brandUserId={automation.brandUserId ?? null}
                />
                <DropboxSend automationId={automation._id} />
                <GoogleDriveSend automationId={automation._id} />
                <OneDriveSend automationId={automation._id} />
                <div role="group" aria-label="History" className="flex items-center">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={!canUndo(editor.history)}
                    title="Undo (Ctrl+Z)"
                    onClick={editor.onUndo}
                  >
                    <Undo2 />
                    <span className="sr-only">Undo</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={!canRedo(editor.history)}
                    title="Redo (Ctrl+Shift+Z)"
                    onClick={editor.onRedo}
                  >
                    <Redo2 />
                    <span className="sr-only">Redo</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="Export as a file"
                    onClick={editor.onExport}
                  >
                    <Download />
                    <span className="sr-only">Export</span>
                  </Button>
                </div>
                <CanvasZoom fitViewOptions={FIT_VIEW}>
                  <Button variant="ghost" size="icon-sm" title="Tidy up" onClick={editor.tidy}>
                    <LayoutGrid />
                    <span className="sr-only">Tidy up</span>
                  </Button>
                </CanvasZoom>
                <FitOnResize canvasRef={canvasRef} fitViewOptions={FIT} />
              </CanvasBar>
              <div
                ref={canvasRef}
                className="bg-background relative mx-2 mb-2 h-96 max-h-[max(14rem,calc(100svh-8rem))] min-h-0 overflow-hidden rounded-lg lg:h-auto lg:flex-1"
                data-testid="canvas"
                data-tour-step-id="tour-editor-canvas"
              >
                <BrandContext value={editor.brand}>
                  <AddAfterContext value={editor.addAfter}>
                    <AgentPartsContext value={editor.showAgentPart}>
                      <InsertOnEdgeContext value={editor.insertOnEdge}>
                        <ReactFlow
                          nodes={[...editor.notes.noteNodes, ...editor.shownNodes]}
                          edges={editor.shownEdges}
                          nodeTypes={canvasNodeTypes}
                          edgeTypes={edgeTypes}
                          style={CANVAS_LINES}
                          minZoom={0.25}
                          onNodesChange={(changes) => {
                            // Notes are kept apart from the steps: they are saved as they change.
                            const all = changes.toArray();
                            const forNotes = all.filter((change) => isNoteId(change.id));
                            const forSteps = all.filter((change) => !isNoteId(change.id));
                            if (forNotes.length > 0) {
                              editor.notes.onNoteChanges(forNotes as NodeChange<NoteFlowNode>[]);
                            }
                            if (forSteps.length > 0) {
                              editor.onNodesChange(
                                new NodeChangeset(forSteps as NodeChange<FlowNode>[]),
                              );
                            }
                          }}
                          onNodeDragStop={(_event, _node, moved) => {
                            for (const node of moved) {
                              if (isNoteId(node.id))
                                editor.notes.onNoteDragStop(node.id, node.position);
                            }
                          }}
                          onEdgesChange={(changes) => {
                            // Lines from a trigger are drawn, not kept: only which is chosen is.
                            const all = changes.toArray();
                            const fromTrigger = (id: string) =>
                              isTriggerId(id.split(">")[0]) &&
                              !editor.edges.some((edge) => edge.id === id);
                            const mine = all.filter(
                              (change) => "id" in change && fromTrigger(change.id),
                            );
                            if (mine.length > 0) {
                              editor.setChosenStarts((current) => {
                                const next = new Set(current);
                                for (const change of mine) {
                                  if (change.type === "select") {
                                    if (change.selected) next.add(change.id);
                                    else next.delete(change.id);
                                  } else if (change.type === "remove") next.delete(change.id);
                                }
                                return next;
                              });
                            }
                            const rest = all.filter((change) => !mine.includes(change));
                            if (rest.length > 0) editor.onEdgesChange(new EdgeChangeset(rest));
                          }}
                          onConnect={editor.onConnect}
                          onConnectEnd={editor.onConnectEnd}
                          isValidConnection={editor.isValidConnection}
                          onReconnectStart={(_event, edge) => {
                            movingRef.current = edge;
                          }}
                          onReconnect={editor.onReconnect}
                          onReconnectEnd={() => {
                            movingRef.current = null;
                          }}
                          // Felt like n8n's canvas: a line snaps to a step let go of near it,
                          // steps land on the dots, and scrolling moves around (pinch or
                          // Ctrl+scroll zooms).
                          connectionRadius={CONNECT_RADIUS}
                          snapToGrid
                          snapGrid={GRID}
                          panOnScroll
                          onBeforeDelete={async ({ nodes: picked, edges: picks }) => {
                            let doomed = picked;
                            let cut = picks;
                            // A line from a trigger, deleted, means it no longer starts that step.
                            const unstarted = cut.filter(
                              (edge) =>
                                isTriggerId(edge.source) &&
                                !doomed.some(
                                  (node) => node.id === edge.source || node.id === edge.target,
                                ),
                            );
                            const doomedTriggers = doomed.filter((node) => node.type === "trigger");
                            if (unstarted.length > 0 || doomedTriggers.length > 0) {
                              editor.change([
                                ...unstarted.map((edge) => ({
                                  op: "disconnect" as const,
                                  source: edge.source,
                                  target: edge.target,
                                })),
                                ...doomedTriggers.map((node) => ({
                                  op: "removeTrigger" as const,
                                  id: node.id,
                                })),
                              ]);
                              editor.setChosenStarts(new Set());
                            }
                            doomed = doomed.filter((node) => node.type !== "trigger");
                            cut = cut.filter((edge) => !isTriggerId(edge.source));
                            // Deleting steps with the keyboard goes the same way as Remove step.
                            if (doomed.length === 0) {
                              return cut.length > 0 ? { nodes: doomed, edges: cut } : false;
                            }
                            const doomedNotes = doomed.filter((node) => isNoteId(node.id));
                            if (doomedNotes.length > 0) {
                              void editor.notes.removeNotes(doomedNotes.map((node) => node.id));
                            }
                            const doomedSteps = doomed.filter((node) => !isNoteId(node.id));
                            if (doomedSteps.length > 0)
                              editor.removeSteps(doomedSteps.map((node) => node.id));
                            return false;
                          }}
                          forceColorMode={editor.resolvedTheme === "dark" ? "dark" : "light"}
                          fitView
                          fitViewOptions={FIT_VIEW}
                        >
                          <Background gap={GRID[0]} />
                          {editor.stepNodes.length > 5 && (
                            <MiniMap
                              pannable
                              zoomable
                              position="bottom-right"
                              className="!bg-card overflow-hidden rounded-lg shadow-md"
                              style={{ width: 168, height: 96 }}
                              nodeColor="var(--muted-foreground)"
                              nodeBorderRadius={12}
                              maskColor="color-mix(in oklab, var(--muted) 70%, transparent)"
                            />
                          )}
                        </ReactFlow>
                      </InsertOnEdgeContext>
                    </AgentPartsContext>
                  </AddAfterContext>
                </BrandContext>
              </div>
              {editor.stepNodes.length === 0 && (
                // Under the canvas, not on it: wherever the trigger sits, nothing covers it.
                <p
                  className="text-muted-foreground mx-2 mb-3 text-center text-sm"
                  data-testid="canvas-first-step-hint"
                >
                  Press Add step to put the first step after the trigger.
                </p>
              )}
            </div>

            {selected && (
              <aside
                key={selected.id}
                aria-label="Settings for this step"
                className="min-h-0 overflow-hidden lg:col-start-3 lg:row-start-1 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300"
              >
                {/* The scrolling happens inside the fixed width, so a scroll bar takes its room
                    from the settings instead of pushing them past the column's edge. Nothing
                    here ever scrolls sideways. */}
                <div className="h-full overflow-x-hidden overflow-y-auto overscroll-contain p-4 lg:w-[22rem]">
                  {selected.type === "step" ? (
                    <StepSettings
                      selected={selected}
                      automationId={automation._id}
                      brand={editor.brand}
                      music={editor.music}
                      captions={editor.captions}
                      show={editor.agentShow?.nodeId === selected.id ? editor.agentShow : undefined}
                      revision={editor.revision}
                      draft={editor.draft}
                      stepNodes={editor.stepNodes}
                      triggers={editor.triggers}
                      testRunId={editor.tests[selected.id]}
                      onTestStarted={(runId) =>
                        editor.setTests((current) => ({ ...current, [selected.id]: runId }))
                      }
                      onChange={(patch) =>
                        editor.setNodes((current) =>
                          current.map((node) =>
                            node.id === selected.id && node.type === "step"
                              ? {
                                  ...node,
                                  data: { ...node.data, node: { ...node.data.node, ...patch } },
                                }
                              : node,
                          ),
                        )
                      }
                      onRemove={() => editor.removeSteps([selected.id])}
                      onDuplicate={() => editor.duplicateSelected([selected.id])}
                      onAddOnFailure={() => editor.addAfter(selected.id, FAILURE_WAY)}
                    />
                  ) : (
                    <>
                      <h2 className="mb-4 text-sm font-semibold">
                        {editor.several
                          ? `Trigger ${triggersOf(editor.triggers).findIndex((each) => each.id === selected.id) + 1}`
                          : "Trigger"}
                      </h2>
                      <TriggerPanel
                        key={selected.id}
                        trigger={
                          triggersOf(editor.triggers).find((each) => each.id === selected.id)
                            ?.trigger ?? editor.trigger
                        }
                        onChange={(next) => editor.changeTrigger(selected.id, next)}
                        automationId={automation._id}
                        automationName={automation.name}
                        hookToken={automation.hookToken}
                        runsAtOnce={automation.runsAtOnce ?? null}
                        // Only one webhook (one address) and one Run now per automation.
                        taken={triggersOf(editor.triggers)
                          .filter((each) => each.id !== selected.id)
                          .map((each) => each.trigger.kind)}
                        {...(editor.several
                          ? {
                              starts: (editor.starts.get(selected.id) ?? []).flatMap((id) => {
                                const step = editor.draft.nodes.find((node) => node.id === id);
                                return step ? [{ id, title: nodeTitle(step) }] : [];
                              }),
                              onStopStarting: (id: string) =>
                                editor.change([
                                  { op: "disconnect", source: selected.id, target: id },
                                ]),
                              onAddStep: () => editor.addAfter(selected.id),
                              onRemove: () => editor.removeTrigger(selected.id),
                            }
                          : {})}
                      />
                    </>
                  )}
                </div>
              </aside>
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
