import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  applyOperations,
  type AutomationDraft,
  type AutomationEdge,
  automationFileName,
  type AutomationNode,
  type Brand,
  canonical,
  copySteps,
  exportAutomation,
  FAILURE_WAY,
  newNodeId,
  type Operation,
  OperationError,
  record,
  redo,
  startHistory,
  isTriggerId,
  replaceTrigger,
  startsByTrigger,
  triggersOf,
  undo,
} from "@takewon/automation-core";
import {
  type Connection,
  type OnConnectEnd,
  type Edge,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import { useQuery } from "convex/react";
import { useTheme } from "next-themes";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { nodeTitle, type Trigger } from "@/lib/automations";
import { downloadJson } from "@/lib/download";
import { copiedSteps, holdSteps } from "@/lib/step-clipboard";
import { useActiveTeam } from "@/lib/team-context";

import { type FlowNode, type StepFlowNode } from "./flow-nodes";
import { useCanvasNotes } from "./canvas-notes";
import { useChainView } from "./chain-view";
import { useLiveRun } from "./live-run";
import { newTriggerKind } from "./trigger-panel";
import { useTeamStepsVersion } from "@/lib/team-steps-sync";
import { type AgentPart } from "./agent-parts";
import { canApply, joinOps, unjoinOps } from "./canvas-joins";
import {
  type TriggerSet,
  isTyping,
  toFlowNode,
  triggerNodes,
  triggerSetOf,
} from "./editor-triggers";
import { useEditorActions } from "./use-editor-actions";
import { canvasEdge } from "./flow-layout";
import { FIT_VIEW } from "./flow-edge";
import { flowEdge } from "./flow-layout";
import { lastNodeIds } from "./flow-layout";
import { openWaysOf } from "./flow-layout";
import { savedEdge } from "./flow-layout";
import { triggerEdges } from "./flow-layout";

const EMPTY_BRAND: Brand = {};
const EMPTY_MUSIC: { name: string; file: string }[] = [];
export const FIT = { ...FIT_VIEW, duration: 200 };

export type Loaded = NonNullable<ReturnType<typeof useQuery<typeof api.automations.get>>>;

/**
 * Everything the automation editor keeps and does: the canvas, undo, saving, the step list
 * and the chosen step. Moved out of the editor component unchanged; making it simpler is
 * dash-rqps.11, which removes the line below.
 */
// fallow-ignore-next-line complexity
export function useAutomationEditor(automation: Loaded) {
  useTeamStepsVersion();
  const { resolvedTheme } = useTheme();
  const team = useActiveTeam();
  const settings = useQuery(api.teamSettings.get, { organizationId: team.id });
  const brand = settings?.brand ?? EMPTY_BRAND;
  const music = settings?.music ?? EMPTY_MUSIC;
  const captions = useMemo(
    () =>
      settings
        ? {
            setup: settings.captions,
            builtIn: settings.builtInCaptionStyles,
            builtInByShape: settings.builtInByShape,
          }
        : undefined,
    [settings],
  );

  const [name, setName] = useState(automation.name);
  const [triggers, setTriggers] = useState<TriggerSet>(() => triggerSetOf(automation));
  const trigger = triggers.trigger;
  const several = (triggers.moreTriggers?.length ?? 0) > 0;
  const notes = useCanvasNotes(automation._id);
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([
    ...triggerNodes(triggers, automation.nodes as AutomationNode[], automation.edges),
    ...(automation.nodes as AutomationNode[]).map(toFlowNode),
  ]);
  // Lines from a trigger are drawn from what each trigger starts, not kept with the
  // others, so which of them is chosen is kept here.
  const [chosenStarts, setChosenStarts] = useState<Set<string>>(() => new Set());
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(
    (automation.edges as AutomationEdge[]).map(canvasEdge),
  );
  const [search, setSearch] = useState("");
  const [runOpen, setRunOpen] = useState(false);

  const stepNodes = nodes.filter((node): node is StepFlowNode => node.type === "step");
  // How many steps are chosen: with more than one, a new step joins them.
  const joining = stepNodes.filter((node) => node.selected).length;
  const selected = nodes.find((node) => node.selected);

  // What would be saved, in the shape the server stores.
  const draft = useMemo(() => {
    const savedNodes: AutomationNode[] = nodes
      .filter((node): node is StepFlowNode => node.type === "step")
      .map((node) => ({
        ...node.data.node,
        position: { x: Math.round(node.position.x), y: Math.round(node.position.y) },
      }));
    const savedEdges: AutomationEdge[] = edges.map(savedEdge);
    return { name, ...triggers, nodes: savedNodes, edges: savedEdges };
  }, [name, triggers, nodes, edges]);
  /** Puts a whole automation on the canvas, keeping what is selected and where the trigger sits. */
  const [revision, setRevision] = useState(0);
  function show(next: AutomationDraft) {
    const chosen = new Set(nodes.filter((node) => node.selected).map((node) => node.id));
    setName(next.name);
    setTriggers(triggerSetOf(next));
    setNodes((current) => [
      ...triggerNodes(next, next.nodes, next.edges, current),
      ...next.nodes.map((node) => ({ ...toFlowNode(node), selected: chosen.has(node.id) })),
    ]);
    setEdges(next.edges.map(canvasEdge));
    // The settings panel keeps what is being typed; a new revision makes it read again.
    setRevision((current) => current + 1);
  }

  // Every state the canvas has been in, for undo and redo.
  const [history, setHistory] = useState(() => startHistory(draft));
  useEffect(() => {
    const timer = setTimeout(() => setHistory((current) => record(current, draft, Date.now())));
    return () => clearTimeout(timer);
  }, [draft]);

  function step(move: typeof undo) {
    const next = move(history);
    if (next === history) return;
    setHistory(next);
    show(next.present);
  }
  const onUndo = () => step(undo);
  const onRedo = () => step(redo);

  // The automation as the server has it. It changes under an open editor when the agent
  // or a teammate edits it.
  const incomingDraft: AutomationDraft = {
    name: automation.name,
    ...triggerSetOf(automation),
    nodes: automation.nodes as AutomationNode[],
    edges: automation.edges,
  };
  const incoming = canonical(incomingDraft);
  const [savedJson, setSavedJson] = useState(incoming);
  const dirty = canonical(draft) !== savedJson;
  const [seen, setSeen] = useState(incoming);
  if (incoming !== seen) {
    setSeen(incoming);
    // Show the change straight away, unless the person has unsaved work of their own.
    if (!dirty && incoming !== savedJson) {
      show(incomingDraft);
      // Its own step in the history, so it can be undone by itself.
      setHistory((current) => record(current, incomingDraft, 0, { merge: false }));
      setSavedJson(incoming);
    }
  }

  // The version triggers run. It differs from the canvas while there is a draft.
  const live = (automation.live as AutomationDraft | null) ?? null;
  const hasDraft = live !== null;
  // Saving goes to a draft while the automation is on, or once it has one.
  const drafting = hasDraft || automation.enabled;
  const draftShown = hasDraft || (automation.enabled && dirty);

  const [tab, setTab] = useState("editor");
  const running = useLiveRun(automation._id);
  // The last test of each step since the editor opened, so its result stays in the panel.
  const [tests, setTests] = useState<Record<string, Id<"runs">>>({});
  const [paletteOpen, setPaletteOpen] = useState(false);
  const chainSize = useChainView(automation._id)?.automations.length ?? 1;

  // Keep the whole automation in view when it opens and whenever a step is added or removed.
  const { fitView, screenToFlowPosition } = useReactFlow();
  const nodeCount = nodes.length + notes.noteNodes.length;
  const panelShown = nodes.some((node) => node.selected);
  useEffect(() => {
    if (tab !== "editor") return;
    // Twice: once straight away, once after the settings panel has taken its space.
    const timers = [60, 350].map((delay) => setTimeout(() => void fitView(FIT), delay));
    return () => timers.forEach(clearTimeout);
  }, [fitView, nodeCount, tab, panelShown, paletteOpen]);

  // What each trigger starts, for its lines and for the "+" on one that starts nothing.
  const starts = useMemo(() => startsByTrigger(draft), [draft]);

  // Each step nothing follows offers a "+" to carry on from it, and so does each way out
  // of an If that nothing hangs off yet.
  const shownNodes = useMemo(() => {
    const last = lastNodeIds(
      stepNodes.map((node) => node.id),
      edges,
    );
    const open = openWaysOf(draft.nodes, draft.edges);
    return nodes.map((node) => {
      if (node.type === "trigger") {
        const idle = starts.size > 1 && (starts.get(node.id)?.length ?? 0) === 0;
        return idle === Boolean(node.data.idle) ? node : { ...node, data: { ...node.data, idle } };
      }
      if (node.type !== "step") return node;
      // While a run goes, each step it has reached shows how it is doing.
      const now = running.steps.get(node.id);
      return {
        ...node,
        data: {
          ...node.data,
          last: last.has(node.id),
          openWays: open.get(node.id),
          status: now?.status,
          jobCount: now?.jobCount,
          note: now?.note,
          failWay: draft.edges.some(
            (edge) => edge.source === node.id && edge.branch === FAILURE_WAY,
          )
            ? ("used" as const)
            : node.selected
              ? ("offered" as const)
              : undefined,
        },
      };
    });
  }, [nodes, stepNodes, edges, draft, running.steps, starts]);

  // The line a new step is being put on, when it was started from a plus on a line.
  const [insertOn, setInsertOn] = useState<{ source: string; target: string } | null>(null);

  // The way out of an If a new step is being hung on, when it was started from that way's plus.
  const [onWay, setOnWay] = useState<string | undefined>(undefined);

  const searchRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  function openPalette() {
    setInsertOn(null);
    setOnWay(undefined);
    setPaletteOpen(true);
    // The list is always there, only hidden: focus its search once it is shown.
    requestAnimationFrame(() => searchRef.current?.focus());
  }

  function addAfter(nodeId: string, way?: string) {
    setNodes((current) => current.map((node) => ({ ...node, selected: node.id === nodeId })));
    openPalette();
    setOnWay(way);
  }

  // A model, memory or tool circle under an Agent step: open the step at that setting.
  const [agentShow, setAgentShow] = useState<
    (AgentPart & { at: number; nodeId: string }) | undefined
  >();
  function showAgentPart(nodeId: string, part: AgentPart) {
    setNodes((current) => current.map((node) => ({ ...node, selected: node.id === nodeId })));
    setAgentShow({ ...part, at: Date.now(), nodeId });
  }
  // Once the step is closed or another is opened, the clicked part no longer applies.
  const [shownFor, setShownFor] = useState(selected?.id);
  if (shownFor !== selected?.id) {
    setShownFor(selected?.id);
    if (agentShow && agentShow.nodeId !== selected?.id) setAgentShow(undefined);
  }

  function insertOnEdge(source: string, target: string) {
    setInsertOn({ source, target });
    setPaletteOpen(true);
  }

  // Letting go of a connection over empty canvas offers a step to put there.
  const onConnectEnd: OnConnectEnd = (_event, connection) => {
    // Only over empty canvas: let go on (or near) a step a line may not join, nothing opens.
    if (connection.toHandle || connection.fromHandle?.type !== "source") return;
    const from = connection.fromNode?.id;
    // From a trigger, only when there are several: with one, a step joined to nothing
    // already runs from it.
    if (from && (!isTriggerId(from) || several)) {
      addAfter(from, connection.fromHandle?.id ?? undefined);
    }
  };

  /**
   * Makes changes through the same operations the agent uses (automation-core/operations),
   * then shows the result. Returns the new draft, or null when a change could not be made.
   */
  function change(ops: Operation[], options: { select?: string; moveTrigger?: boolean } = {}) {
    let next: AutomationDraft;
    try {
      next = applyOperations(draft, ops);
    } catch (caught) {
      toast.error(caught instanceof OperationError ? caught.message : "That could not be done.");
      return null;
    }
    // A change to the steps themselves (adding, pasting, removing) is undone on its own,
    // even straight after another; typing in a setting is undone a run of keys at a time.
    setHistory((current) => record(current, next, Date.now(), { merge: false }));
    setTriggers(triggerSetOf(next));
    setNodes((current) => {
      const known = new Map(current.map((node) => [node.id, node]));
      const steps = next.nodes.map((node): FlowNode => {
        const flow = toFlowNode(node);
        const shown = known.get(node.id);
        return {
          ...(shown?.type === "step" ? shown : {}),
          ...flow,
          selected: options.select ? node.id === options.select : (shown?.selected ?? false),
        };
      });
      const start = triggerNodes(
        next,
        next.nodes,
        next.edges,
        current,
        options.moveTrigger,
        options.select,
      );
      return [...start, ...steps];
    });
    setEdges(next.edges.map(canvasEdge));
    return next;
  }

  /** Removes steps and joins what fed each one to what it fed, so the flow stays in one piece. */
  function removeSteps(ids: string[]) {
    change([{ op: "remove", ids }]);
  }

  const chosenSteps = () =>
    nodes.filter((node) => node.selected && node.type === "step").map((node) => node.id);

  /** Makes a paste or duplicate, then selects what it made. */
  function addCopy(op: Operation, said: string) {
    const before = new Set(draft.nodes.map((node) => node.id));
    const next = change([op]);
    if (!next) return;
    const made = new Set(next.nodes.filter((node) => !before.has(node.id)).map((node) => node.id));
    setNodes((current) => current.map((node) => ({ ...node, selected: made.has(node.id) })));
    toast.success(said);
  }

  function copySelected() {
    const ids = chosenSteps();
    if (ids.length === 0) return;
    holdSteps(copySteps(draft, ids));
    toast.success(ids.length === 1 ? "Copied the step." : `Copied ${ids.length} steps.`);
  }

  function pasteHere() {
    const steps = copiedSteps();
    if (!steps || steps.nodes.length === 0) {
      toast.error("Copy a step first. Select it and press Ctrl+C.");
      return;
    }
    const ids = chosenSteps();
    // One step chosen: the copy carries on from it. Otherwise it starts from the start.
    const after = ids.length === 1 ? ids[0] : undefined;
    addCopy(
      { op: "paste", steps, after },
      after
        ? `Pasted after ${nodeTitle(draft.nodes.find((node) => node.id === after)!)}.`
        : "Pasted.",
    );
  }

  function duplicateSelected(ids = chosenSteps()) {
    if (ids.length === 0) return;
    addCopy(
      { op: "duplicate", ids },
      ids.length === 1 ? "Duplicated the step." : `Duplicated ${ids.length} steps.`,
    );
  }

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || isTyping(event.target)) return;
    // Leave copying text the person has highlighted on the page alone.
    if (window.getSelection()?.toString()) return;
    const key = event.key.toLowerCase();
    if (tab !== "editor" && key !== "z" && key !== "y") return;
    if (key === "c") copySelected();
    else if (key === "v") pasteHere();
    else if (key === "d") duplicateSelected();
    else if (key === "z" || key === "y") {
      if (key === "y" || event.shiftKey) onRedo();
      else onUndo();
    } else return;
    event.preventDefault();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  function tidy() {
    change([{ op: "tidy" }], { moveTrigger: true });
    setTimeout(() => void fitView(FIT), 60);
  }

  const shownEdges = useMemo(
    () => [
      ...triggerEdges(
        stepNodes.map((node) => node.id),
        edges,
        starts.size > 1 ? starts : undefined,
      )
        // A trigger's line follows what it starts: it is not dragged to another step.
        .map((edge) => ({ ...edge, reconnectable: false }))
        .map((edge) => (chosenStarts.has(edge.id) ? { ...edge, selected: true } : edge)),
      ...edges.map((edge) => ({
        ...flowEdge(edge),
        // The line into the step a run is on moves.
        animated: running.steps.get(edge.target)?.status === "running",
      })),
    ],
    [stepNodes, edges, running.steps, starts, chosenStarts],
  );

  /** Changes one trigger's settings as they are typed in its panel. */
  function changeTrigger(id: string, next: Trigger) {
    setTriggers((current) => replaceTrigger({ ...current, nodes: [], edges: [] }, id, next));
    setNodes((current) =>
      current.map((node) =>
        node.type === "trigger" && node.id === id
          ? { ...node, data: { ...node.data, trigger: next } }
          : node,
      ),
    );
  }

  /** Adds another trigger and opens its settings, to pick what it is and what it starts. */
  function addTriggerHere() {
    const id = `__trigger_${
      Math.max(
        1,
        ...(triggers.moreTriggers ?? []).map((each) => Number(each.id.split("_").pop()) || 1),
      ) + 1
    }`;
    change([{ op: "addTrigger", trigger: newTriggerKind(triggersOf(triggers)) }], { select: id });
  }

  function removeTrigger(id: string) {
    change([{ op: "removeTrigger", id }]);
  }

  function addNode(type: string) {
    const id = newNodeId(draft.nodes, type);
    setPaletteOpen(false);
    setSearch("");
    const onLine = insertOn && draft.nodes.some((node) => node.id === insertOn.target);
    // After a trigger when one is chosen and there are several; with one, a step joined to
    // nothing already runs from it.
    const after =
      selected?.type === "step" || (selected?.type === "trigger" && several)
        ? selected.id
        : undefined;
    // With several steps chosen, the new step joins them: it runs once all have finished.
    const chosen = chosenSteps();
    const join = !onWay && chosen.length > 1 ? chosen.filter((other) => other !== after) : [];
    change(
      [
        insertOn && onLine
          ? {
              op: "add",
              type,
              id,
              before: insertOn.target,
              after: isTriggerId(insertOn.source) ? undefined : insertOn.source,
            }
          : {
              op: "add",
              type,
              id,
              after,
              ...(after && onWay ? { branch: onWay } : {}),
              ...(join.length > 0 ? { join } : {}),
            },
      ],
      { select: id },
    );
    setInsertOn(null);
    setOnWay(undefined);
  }

  // Drawing a line goes the same way as the agent's "connect", so a line out of an If
  // carries the way it left by.
  function onConnect(connection: Connection) {
    const ops = joinOps(connection, several);
    if (ops.length > 0) change(ops);
  }

  // A line that is being dragged to another step, while it is: the old line is left out
  // when checking whether the new one may be drawn.
  const movingRef = useRef<Edge | null>(null);

  // Only a line the automation could keep lights up a step as it is dragged over: not into a
  // step's own start, not round in a loop, not a second line between the same two steps.
  function isValidConnection(connection: Connection | Edge) {
    const ops = joinOps(connection, several);
    if (ops.length === 0) return false;
    const old = movingRef.current;
    return canApply(draft, old ? [...unjoinOps(old), ...ops] : ops);
  }

  // Dragging the end of a line onto another step moves the line there.
  function onReconnect(old: Edge, connection: Connection) {
    const ops = joinOps(connection, several);
    if (ops.length > 0) change([...unjoinOps(old), ...ops]);
  }

  /** Saves the automation on the canvas to the person's computer as a file. */
  function onExport() {
    const { file, notes } = exportAutomation(draft);
    downloadJson(automationFileName(draft.name), file);
    toast.success("Saved as a file", { description: notes[0] });
  }

  const { busy, onSave, onPublish, onDiscard, onToggle, onRun, startsOnUpload, runChoice } =
    useEditorActions({
      automation,
      draft,
      dirty,
      hasDraft,
      savedJson,
      setSavedJson,
      show,
      several,
      triggers,
    });

  const query = search.trim().toLowerCase();

  return {
    shownNodes,
    resolvedTheme,
    settings,
    brand,
    music,
    captions,
    name,
    setName,
    triggers,
    trigger,
    several,
    notes,
    nodes,
    setNodes,
    onNodesChange,
    setChosenStarts,
    edges,
    onEdgesChange,
    search,
    setSearch,
    busy,
    runOpen,
    setRunOpen,
    stepNodes,
    joining,
    selected,
    draft,
    revision,
    show,
    history,
    step,
    onUndo,
    onRedo,
    savedJson,
    dirty,
    live,
    hasDraft,
    drafting,
    draftShown,
    tab,
    setTab,
    running,
    tests,
    setTests,
    paletteOpen,
    setPaletteOpen,
    chainSize,
    fitView,
    screenToFlowPosition,
    starts,
    searchRef,
    canvasRef,
    openPalette,
    addAfter,
    agentShow,
    showAgentPart,
    insertOnEdge,
    onConnectEnd,
    change,
    removeSteps,
    duplicateSelected,
    tidy,
    shownEdges,
    changeTrigger,
    addTriggerHere,
    removeTrigger,
    addNode,
    onConnect,
    movingRef,
    isValidConnection,
    onReconnect,
    onExport,
    onSave,
    onPublish,
    onDiscard,
    onToggle,
    startsOnUpload,
    runChoice,
    onRun,
    query,
  };
}
