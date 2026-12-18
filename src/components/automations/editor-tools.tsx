"use client";

import { canRedo, canUndo } from "@takewon/automation-core";
import { Download, LayoutGrid, Plus, Redo2, StickyNote, Undo2 } from "lucide-react";
import type { MouseEvent, RefObject } from "react";

import { Button } from "@/components/ui/button";

import { CanvasBar, CanvasZoom, FitOnResize } from "./canvas-bar";
import { notePlace } from "./canvas-notes";
import { ClientPicker } from "./client-picker";
import { DropboxSend } from "./dropbox-send";
import { FIT_VIEW } from "./flow-edge";
import { GoogleDriveSend } from "./google-drive-send";
import { LiveRunBadge } from "./live-run";
import { OneDriveSend } from "./onedrive-send";
import { FIT, type Loaded, type useAutomationEditor } from "./use-automation-editor";

type EditorState = ReturnType<typeof useAutomationEditor>;

/** Puts a new note in the middle of the canvas, out of the way of steps and other notes. */
function addNoteInMiddle(editor: EditorState, event: MouseEvent<HTMLButtonElement>) {
  const canvas = event.currentTarget
    .closest("[data-canvas-cell]")
    ?.querySelector("[data-testid=canvas]")
    ?.getBoundingClientRect();
  if (!canvas) return;
  const middle = editor.screenToFlowPosition({
    x: canvas.left + canvas.width / 2,
    y: canvas.top + canvas.height / 2,
  });
  void editor.notes.addNote(notePlace(middle, [...editor.notes.noteNodes, ...editor.nodes]));
}

function HistoryButtons({ editor }: { editor: EditorState }) {
  return (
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
      <Button variant="ghost" size="icon-sm" title="Export as a file" onClick={editor.onExport}>
        <Download />
        <span className="sr-only">Export</span>
      </Button>
    </div>
  );
}

/** The canvas's own bar: adding steps and notes, the live run, where files go, undo, zoom. */
export function EditorTools({
  editor,
  automation,
  canvasRef,
}: {
  editor: EditorState;
  automation: Loaded;
  canvasRef: RefObject<HTMLDivElement | null>;
}) {
  return (
    <CanvasBar>
      <Button
        variant="outline"
        size="sm"
        aria-expanded={editor.paletteOpen}
        data-tour-step-id="tour-editor-add"
        onClick={() => (editor.paletteOpen ? editor.setPaletteOpen(false) : editor.openPalette())}
      >
        <Plus />
        {editor.joining > 1 ? `Add a step after these ${editor.joining}` : "Add step"}
      </Button>
      <Button
        variant="outline"
        size="sm"
        data-tour-step-id="tour-editor-note"
        onClick={(event) => addNoteInMiddle(editor, event)}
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
      <HistoryButtons editor={editor} />
      <CanvasZoom fitViewOptions={FIT_VIEW}>
        <Button variant="ghost" size="icon-sm" title="Tidy up" onClick={editor.tidy}>
          <LayoutGrid />
          <span className="sr-only">Tidy up</span>
        </Button>
      </CanvasZoom>
      <FitOnResize canvasRef={canvasRef} fitViewOptions={FIT} />
    </CanvasBar>
  );
}
