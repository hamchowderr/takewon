"use client";

import { type ReactNode, useState } from "react";
import { toast } from "sonner";

import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { errorMessage } from "@/lib/catalog";

/** What a drive's `forAutomation` query says about one automation's send. */
type DriveSendState = {
  on: boolean;
  canSwitch: boolean;
  account: string;
  mine: boolean;
  folder: string;
};

/**
 * The "Send to <drive>" row on an automation: a switch, and the folder finished files go
 * to. Saved at once, apart from the canvas's own Save. With `editFolder`, the folder's
 * owner can change it in place; otherwise it is shown as text.
 */
export function CloudDriveSend({
  drive,
  slug,
  logo,
  state,
  setSend,
  editFolder = false,
}: {
  drive: string;
  slug: string;
  logo: ReactNode;
  state: DriveSendState | null | undefined;
  setSend: (args: { on: boolean; folder?: string }) => Promise<unknown>;
  editFolder?: boolean;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  if (!state) return null;

  async function save(on: boolean, folder?: string) {
    try {
      // The folder shown beside the switch says where files go, so no message pops up.
      await setSend({ on, ...(folder !== undefined ? { folder } : {}) });
    } catch (caught) {
      toast.error(errorMessage(caught, "That could not be changed."));
    }
  }

  const id = `${slug}-send`;
  return (
    <div className="text-muted-foreground flex items-center gap-2 text-sm" data-drive-send={slug}>
      {logo}
      <Switch
        id={id}
        checked={state.on}
        disabled={!state.canSwitch}
        onCheckedChange={(on) => void save(on)}
        aria-label={`Send finished files to ${drive}`}
      />
      <label htmlFor={id} className="shrink-0">
        Send to {drive}
      </label>
      {state.on && !editFolder && (
        <span
          className="text-foreground max-w-56 truncate"
          title={state.mine ? undefined : `Goes to ${state.account}'s ${drive}.`}
        >
          {state.folder}
        </span>
      )}
      {state.on &&
        editFolder &&
        (editing !== null ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const folder = editing.trim();
              setEditing(null);
              void save(true, folder);
            }}
          >
            <Input
              autoFocus
              value={editing}
              onChange={(event) => setEditing(event.target.value)}
              onBlur={() => setEditing(null)}
              onKeyDown={(event) => event.key === "Escape" && setEditing(null)}
              aria-label={`${drive} folder for finished files`}
              placeholder="/takewon/Your automation"
              className="h-8 w-56"
            />
          </form>
        ) : (
          <button
            type="button"
            className="text-foreground max-w-56 truncate underline-offset-4 hover:underline disabled:no-underline"
            disabled={!state.mine}
            title={
              state.mine
                ? `Change the ${drive} folder`
                : `Goes to ${state.account}'s ${drive}. Only they can change the folder.`
            }
            onClick={() => setEditing(state.folder)}
          >
            {state.folder}
          </button>
        ))}
    </div>
  );
}
