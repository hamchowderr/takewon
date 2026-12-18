"use client";

import { isTriggerId } from "@takewon/automation-core";
import {
  Background,
  type Edge,
  type EdgeChange,
  EdgeChangeset,
  MiniMap,
  type Node,
  type NodeChange,
  NodeChangeset,
  ReactFlow,
} from "@xyflow/react";
import type { RefObject } from "react";

import { AgentPartsContext } from "./agent-parts";
import { CONNECT_RADIUS, GRID } from "./canvas-joins";
import { isNoteId } from "./canvas-notes";
import { CANVAS_LINES, edgeTypes, FIT_VIEW, InsertOnEdgeContext } from "./flow-edge";
import { AddAfterContext, BrandContext, type FlowNode, nodeTypes } from "./flow-nodes";
import { type NoteFlowNode, noteNodeTypes } from "./note-node";
import type { useAutomationEditor } from "./use-automation-editor";

type EditorState = ReturnType<typeof useAutomationEditor>;

/** Steps and the team's notes, side by side on one canvas. */
const canvasNodeTypes = { ...nodeTypes, ...noteNodeTypes };

/** Notes are kept apart from the steps: they are saved as they change. */
function nodeChanges(editor: EditorState, all: NodeChange[]) {
  const forNotes = all.filter((change) => isNoteId(change.id));
  const forSteps = all.filter((change) => !isNoteId(change.id));
  if (forNotes.length > 0) editor.notes.onNoteChanges(forNotes as NodeChange<NoteFlowNode>[]);
  if (forSteps.length > 0) {
    editor.onNodesChange(new NodeChangeset(forSteps as NodeChange<FlowNode>[]));
  }
}

/** Which drawn trigger lines are chosen, after select and remove changes to them. */
export function chosenAfter(current: Set<string>, changes: EdgeChange[]): Set<string> {
  const next = new Set(current);
  for (const change of changes) {
    if (change.type === "select") {
      if (change.selected) next.add(change.id);
      else next.delete(change.id);
    } else if (change.type === "remove") next.delete(change.id);
  }
  return next;
}

/** Lines from a trigger are drawn, not kept: only which is chosen is. */
function edgeChanges(editor: EditorState, all: EdgeChange[]) {
  const fromTrigger = (id: string) =>
    isTriggerId(id.split(">")[0]) && !editor.edges.some((edge) => edge.id === id);
  const mine = all.filter((change) => "id" in change && fromTrigger(change.id));
  if (mine.length > 0) editor.setChosenStarts((current) => chosenAfter(current, mine));
  const rest = all.filter((change) => !mine.includes(change));
  if (rest.length > 0) editor.onEdgesChange(new EdgeChangeset(rest));
}

/** Trigger lines and triggers about to be deleted, as changes to the draft. */
function triggerCuts(editor: EditorState, doomed: Node[], cut: Edge[]) {
  // A line from a trigger, deleted, means it no longer starts that step.
  const unstarted = cut.filter(
    (edge) =>
      isTriggerId(edge.source) &&
      !doomed.some((node) => node.id === edge.source || node.id === edge.target),
  );
  const doomedTriggers = doomed.filter((node) => node.type === "trigger");
  if (unstarted.length === 0 && doomedTriggers.length === 0) return;
  editor.change([
    ...unstarted.map((edge) => ({
      op: "disconnect" as const,
      source: edge.source,
      target: edge.target,
    })),
    ...doomedTriggers.map((node) => ({ op: "removeTrigger" as const, id: node.id })),
  ]);
  editor.setChosenStarts(new Set());
}

/** Deleting with the keyboard goes the same way as Remove step, and notes go on their own. */
function beforeDelete<N extends Node, E extends Edge>(
  editor: EditorState,
  picked: N[],
  picks: E[],
) {
  triggerCuts(editor, picked, picks);
  const doomed = picked.filter((node) => node.type !== "trigger");
  const cut = picks.filter((edge) => !isTriggerId(edge.source));
  if (doomed.length === 0) return cut.length > 0 ? { nodes: doomed, edges: cut } : false;
  const doomedNotes = doomed.filter((node) => isNoteId(node.id));
  if (doomedNotes.length > 0) void editor.notes.removeNotes(doomedNotes.map((node) => node.id));
  const doomedSteps = doomed.filter((node) => !isNoteId(node.id));
  if (doomedSteps.length > 0) editor.removeSteps(doomedSteps.map((node) => node.id));
  return false;
}

/** The canvas of steps, triggers and notes, with the hint under it while it is empty. */
export function EditorCanvas({
  editor,
  canvasRef,
  movingRef,
}: {
  editor: EditorState;
  canvasRef: RefObject<HTMLDivElement | null>;
  movingRef: RefObject<Edge | null>;
}) {
  return (
    <>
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
                  onNodesChange={(changes) => nodeChanges(editor, changes.toArray())}
                  onNodeDragStop={(_event, _node, moved) => {
                    for (const node of moved) {
                      if (isNoteId(node.id)) editor.notes.onNoteDragStop(node.id, node.position);
                    }
                  }}
                  onEdgesChange={(changes) => edgeChanges(editor, changes.toArray())}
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
                  onBeforeDelete={async ({ nodes, edges }) => beforeDelete(editor, nodes, edges)}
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
    </>
  );
}
