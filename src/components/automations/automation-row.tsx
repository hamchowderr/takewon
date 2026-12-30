"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import {
  automationFileName,
  type AutomationNode,
  exportAutomation,
} from "@takewon/automation-core";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { toast } from "sonner";

import {
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { ItemBadge, ItemRow, MetaLine } from "@/components/ui/item-list";
import { Switch } from "@/components/ui/switch";
import { triggerSummary } from "@/lib/automations";
import { downloadJson } from "@/lib/download";
import { dayAndTime, dayOf, exactly } from "@/lib/when";

import { FlowStrip } from "./flow-strip";
import { RunStatusBadge } from "./run-status";

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

type Automation = FunctionReturnType<typeof api.automations.automations.list>[number];
type Client = FunctionReturnType<typeof api.team.clients.list>[number];
export type Folder = FunctionReturnType<typeof api.automations.automationFolders.list>[number];

/**
 * The last run shows on a row only while it is going or needs someone. A finished run is
 * not news on the list, and a green tick read as if the automation itself were done.
 */
const NEEDS_A_LOOK = new Set<string>(["running", "waiting", "waiting_approval", "failed"]);

export function AutomationRow({
  automation,
  folders,
  client,
  workflow,
  onSwitch,
  onMove,
  onRemove,
}: {
  automation: Automation;
  folders: Folder[];
  client: Client | null;
  /** The name of the workflow it is part of, if any. */
  workflow: string | null;
  onSwitch: (enabled: boolean) => void;
  onMove: (folderId: Id<"automationFolders"> | null) => void;
  onRemove: () => void;
}) {
  const others = automation.moreTriggers.length;
  return (
    <ItemRow
      data-automation={automation._id}
      name={automation.name}
      href={`/automations/${automation._id}`}
      meta={
        <MetaLine>
          <span title={exactly(automation.updatedAt)}>
            Last updated {dayAndTime(automation.updatedAt)}
          </span>
          <span title={exactly(automation.createdAt)}>Created {dayOf(automation.createdAt)}</span>
          <span>
            {triggerSummary(automation.trigger)}
            {others > 0 && `, or ${others === 1 ? "one other way" : `${others} other ways`}`}
          </span>
          <FlowStrip
            size="sm"
            oneRow
            maxColumns={5}
            trigger={automation.trigger}
            nodes={automation.nodes as AutomationNode[]}
            edges={automation.edges}
          />
        </MetaLine>
      }
      badges={
        <>
          {client && <ItemBadge title="The client it works for">{client.name}</ItemBadge>}
          {workflow && (
            <ItemBadge title="The workflow it is part of">{workflow} workflow</ItemBadge>
          )}
          {automation.hasDraft && (
            <ItemBadge dot="amber" title="Has changes that are not published yet">
              Draft
            </ItemBadge>
          )}
          {automation.lastRun && NEEDS_A_LOOK.has(automation.lastRun.status) && (
            <Link
              href={`/automations/${automation._id}/runs/${automation.lastRun._id}`}
              title={`Last run ${when.format(automation.lastRun.startedAt)}`}
              className="rounded-4xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <RunStatusBadge status={automation.lastRun.status} />
              <span className="sr-only">, last run {dayAndTime(automation.lastRun.startedAt)}</span>
            </Link>
          )}
          <span className="bg-background inline-flex h-7 items-center gap-2 rounded-lg px-2.5 text-xs font-medium shadow-xs">
            <Switch
              size="sm"
              aria-label={`${automation.name} is ${automation.enabled ? "on" : "off"}`}
              checked={automation.enabled}
              onCheckedChange={onSwitch}
            />
            <span aria-hidden="true">{automation.enabled ? "On" : "Off"}</span>
          </span>
        </>
      }
      menuLabel={`More for ${automation.name}`}
      menu={
        <>
          <DropdownMenuItem asChild>
            <Link href={`/automations/${automation._id}`}>Open</Link>
          </DropdownMenuItem>
          {folders.length > 0 && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Move to folder</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup
                  value={automation.folderId ?? ""}
                  onValueChange={(value) =>
                    onMove(value ? (value as Id<"automationFolders">) : null)
                  }
                >
                  <DropdownMenuRadioItem value="">No folder</DropdownMenuRadioItem>
                  {folders.map((each) => (
                    <DropdownMenuRadioItem key={each._id} value={each._id}>
                      {each.name}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          <DropdownMenuItem
            onSelect={() => {
              const { file, notes } = exportAutomation({
                name: automation.name,
                trigger: automation.trigger,
                nodes: automation.nodes as AutomationNode[],
                edges: automation.edges,
              });
              downloadJson(automationFileName(automation.name), file);
              toast.success("Saved as a file", { description: notes[0] });
            }}
          >
            Export as a file
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={onRemove}>
            Delete
          </DropdownMenuItem>
        </>
      }
    />
  );
}
