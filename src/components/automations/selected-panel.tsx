"use client";

import { FAILURE_WAY, triggersOf } from "@takewon/automation-core";

import { nodeTitle } from "@/lib/automations";

import { StepSettings } from "./step-settings";
import { TriggerPanel } from "./trigger-panel";
import type { Loaded, useAutomationEditor } from "./use-automation-editor";

type EditorState = ReturnType<typeof useAutomationEditor>;
type Selected = NonNullable<EditorState["selected"]>;
type SelectedStepNode = Extract<Selected, { type: "step" }>;

/** The settings of the chosen step. */
function SelectedStep({
  editor,
  automation,
  selected,
}: {
  editor: EditorState;
  automation: Loaded;
  selected: SelectedStepNode;
}) {
  return (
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
              ? { ...node, data: { ...node.data, node: { ...node.data.node, ...patch } } }
              : node,
          ),
        )
      }
      onRemove={() => editor.removeSteps([selected.id])}
      onDuplicate={() => editor.duplicateSelected([selected.id])}
      onAddOnFailure={() => editor.addAfter(selected.id, FAILURE_WAY)}
    />
  );
}

/** With several triggers: which steps this one starts, and stopping or removing it. */
function severalProps(editor: EditorState, id: string) {
  if (!editor.several) return {};
  return {
    starts: (editor.starts.get(id) ?? []).flatMap((stepId) => {
      const step = editor.draft.nodes.find((node) => node.id === stepId);
      return step ? [{ id: stepId, title: nodeTitle(step) }] : [];
    }),
    onStopStarting: (stepId: string) =>
      editor.change([{ op: "disconnect", source: id, target: stepId }]),
    onAddStep: () => editor.addAfter(id),
    onRemove: () => editor.removeTrigger(id),
  };
}

/** The settings of the chosen trigger, numbered when there are several. */
function SelectedTrigger({
  editor,
  automation,
  id,
}: {
  editor: EditorState;
  automation: Loaded;
  id: string;
}) {
  const triggers = triggersOf(editor.triggers);
  const at = triggers.findIndex((each) => each.id === id);
  return (
    <>
      <h2 className="mb-4 text-sm font-semibold">
        {editor.several ? `Trigger ${at + 1}` : "Trigger"}
      </h2>
      <TriggerPanel
        key={id}
        trigger={triggers[at]?.trigger ?? editor.trigger}
        onChange={(next) => editor.changeTrigger(id, next)}
        automationId={automation._id}
        automationName={automation.name}
        hookToken={automation.hookToken}
        runsAtOnce={automation.runsAtOnce ?? null}
        // Only one webhook (one address) and one Run now per automation.
        taken={triggers.filter((each) => each.id !== id).map((each) => each.trigger.kind)}
        {...severalProps(editor, id)}
      />
    </>
  );
}

/** The right-hand column: the chosen step's or trigger's settings. */
export function SelectedPanel({
  editor,
  automation,
  selected,
}: {
  editor: EditorState;
  automation: Loaded;
  selected: Selected;
}) {
  return (
    <aside
      aria-label="Settings for this step"
      className="min-h-0 overflow-hidden lg:col-start-3 lg:row-start-1 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300"
    >
      {/* The scrolling happens inside the fixed width, so a scroll bar takes its room
          from the settings instead of pushing them past the column's edge. Nothing
          here ever scrolls sideways. */}
      <div className="h-full overflow-x-hidden overflow-y-auto overscroll-contain p-4 lg:w-[22rem]">
        {selected.type === "step" ? (
          <SelectedStep editor={editor} automation={automation} selected={selected} />
        ) : (
          <SelectedTrigger editor={editor} automation={automation} id={selected.id} />
        )}
      </div>
    </aside>
  );
}
