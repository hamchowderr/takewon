"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { type Starter, suggestedStarters } from "@takewon/automation-core";
import { useMutation, useQuery } from "convex/react";
import { ChevronLeft, FolderOpen, FolderPlus, Plus, Workflow } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { ItemList, Pager, usePages } from "@/components/ui/item-list";

import { Skeleton } from "@/components/ui/skeleton";

import { errorMessage } from "@/lib/catalog";

import { switchedSentence } from "@/lib/automations";
import { useActiveTeam } from "@/lib/team-context";

import { TeamFollowOns } from "./follow-ons";
import { SuggestedTemplates } from "./suggested-templates";

import { TemplateGallery } from "./template-gallery";
import { AutomationFolderRow, FolderDialog, type FolderDialogState } from "./automation-folders";
import { ImportAutomation, RemoveAutomationDialog } from "./automation-dialogs";
import { AutomationRow } from "./automation-row";
import { WaitingApprovals } from "./waiting-approvals";

export function AutomationsView() {
  const team = useActiveTeam();
  const router = useRouter();
  const automations = useQuery(api.automations.automations.list, { organizationId: team.id });
  const create = useMutation(api.automations.automations.create);
  const setEnabled = useMutation(api.automations.automations.setEnabled);
  const clients = useQuery(api.team.clients.list, { organizationId: team.id });
  const goals = useQuery(api.storyboards.contentGoals.get, { organizationId: team.id });
  const teamFolders = useQuery(api.automations.automationFolders.list, { organizationId: team.id });
  const workflows = useQuery(api.automations.workflows.list, { organizationId: team.id });
  const moveTo = useMutation(api.automations.automationFolders.moveAutomation);
  const [folderDialog, setFolderDialog] = useState<FolderDialogState | null>(null);
  const [folderName, setFolderName] = useState("");
  // ?folder= is the folder that is open.
  const folderId = useSearchParams().get("folder");
  const folders = useMemo(() => teamFolders ?? [], [teamFolders]);
  const folder = folders.find((each) => each._id === folderId) ?? null;

  const here = useMemo(() => {
    const all = automations ?? [];
    const known = new Set(folders.map((each) => each._id as string));
    return folderId
      ? all.filter((automation) => automation.folderId === folderId)
      : all.filter((automation) => automation.folderId === null || !known.has(automation.folderId));
  }, [automations, folders, folderId]);
  const { shown, pager } = usePages(here, "automations");

  const [pending, setPending] = useState(false);
  const [removing, setRemoving] = useState<{ id: Id<"automations">; name: string } | null>(null);

  async function onCreate(starter: Starter | null, name: string) {
    setPending(true);
    try {
      const id = await create({
        organizationId: team.id,
        name,
        starterId: starter?.id,
      });
      router.push(`/automations/${id}`, { transitionTypes: ["nav-forward"] });
    } catch (caught) {
      toast.error(errorMessage(caught, "The automation could not be created. Try again."));
      setPending(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Automations</h1>
          <p className="text-muted-foreground max-w-2xl text-sm">
            Chains of steps that run by themselves: when a file arrives, on a schedule, or when
            another tool calls them.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ImportAutomation organizationId={team.id} disabled={pending} onBusy={setPending} />
          {!folder && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setFolderName("");
                setFolderDialog({ mode: "new" });
              }}
            >
              <FolderPlus />
              New folder
            </Button>
          )}
          <Button asChild size="sm">
            <Link href="/automations/new" transitionTypes={["nav-forward"]}>
              <Plus />
              New automation
            </Link>
          </Button>
        </div>
      </div>

      <WaitingApprovals organizationId={team.id} />

      {folder && (
        <nav aria-label="Folder" className="flex items-center gap-1.5 text-sm">
          <Link
            href="/automations"
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
            All Automations
          </Link>
          <span aria-hidden="true" className="text-muted-foreground">
            /
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <FolderOpen className="text-muted-foreground size-4" aria-hidden="true" />
            {folder.name}
          </span>
        </nav>
      )}

      {automations === undefined ? (
        <Skeleton className="h-48 rounded-xl" />
      ) : automations.length === 0 && folders.length === 0 ? (
        <div className="grid gap-5">
          <div className="flex items-center gap-3">
            <div className="bg-muted flex size-10 shrink-0 items-center justify-center rounded-lg">
              <Workflow className="size-5" aria-hidden="true" />
            </div>
            <div className="grid gap-0.5">
              <h2 className="font-medium">Start from a template</h2>
              <p className="text-muted-foreground text-sm">
                Pick one to see what it does and name it. Change it on the canvas, switch it on, and
                it runs by itself.
              </p>
            </div>
          </div>
          <TemplateGallery
            disabled={pending}
            emptyCanvas={false}
            suggested={suggestedStarters(goals?.kinds ?? [])}
            onCreate={onCreate}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {folderId && !folder ? (
            <p className="text-muted-foreground bg-surface rounded-xl px-5 py-8 text-sm">
              This folder is no longer here.{" "}
              <Link href="/automations" className="text-foreground underline">
                See all automations
              </Link>
            </p>
          ) : folder && here.length === 0 ? (
            <p className="text-muted-foreground bg-surface rounded-xl px-5 py-8 text-sm">
              Nothing is in this folder yet. Move an automation here with Move to folder in its menu
              on the main list.
            </p>
          ) : (
            <ItemList label={folder ? `Automations for ${folder.name}` : "Automations"}>
              {!folder &&
                folders.map((each) => (
                  <AutomationFolderRow
                    key={each._id}
                    folder={each}
                    onRename={() => {
                      setFolderName(each.name);
                      setFolderDialog({ mode: "rename", id: each._id, name: each.name });
                    }}
                    onDelete={() =>
                      setFolderDialog({
                        mode: "delete",
                        id: each._id,
                        name: each.name,
                        count: each.count,
                      })
                    }
                  />
                ))}
              {shown.map((automation) => (
                <AutomationRow
                  key={automation._id}
                  automation={automation}
                  folders={folders}
                  client={clients?.find((client) => client._id === automation.clientId) ?? null}
                  workflow={
                    workflows?.find((each) =>
                      each.automations.some((one) => one.automationId === automation._id),
                    )?.name ?? null
                  }
                  onSwitch={async (enabled) => {
                    try {
                      await setEnabled({ automationId: automation._id, enabled });
                      toast.success(switchedSentence(automation.name, automation.trigger, enabled));
                    } catch (caught) {
                      toast.error(errorMessage(caught, "It could not be switched on."));
                    }
                  }}
                  onMove={async (folderId) => {
                    try {
                      await moveTo({ automationId: automation._id, folderId });
                      const where = folders.find((each) => each._id === folderId)?.name;
                      toast.success(where ? `Moved to ${where}` : "Moved out of the folder");
                    } catch (caught) {
                      toast.error(errorMessage(caught, "It could not be moved."));
                    }
                  }}
                  onRemove={() => setRemoving({ id: automation._id, name: automation.name })}
                />
              ))}
            </ItemList>
          )}
          <Pager {...pager} noun="automations" />
          {!folder && <SuggestedTemplates organizationId={team.id} automations={automations} />}
          {/* Templates that follow on from the ones the team has, moved here from Home. */}
          {!folder && <TeamFollowOns organizationId={team.id} />}
        </div>
      )}

      <FolderDialog
        organizationId={team.id}
        dialog={folderDialog}
        name={folderName}
        onName={setFolderName}
        onClose={() => setFolderDialog(null)}
      />

      <RemoveAutomationDialog removing={removing} onClose={() => setRemoving(null)} />
    </>
  );
}
