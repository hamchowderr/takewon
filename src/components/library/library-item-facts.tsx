"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useAction, useMutation, useQuery } from "convex/react";
import { Play, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { errorMessage } from "@/lib/catalog";

import { PickList } from "@/components/ui/pick-list";
import { useRenameItem } from "./use-rename-item";

export function TagEditor({ itemId, tags }: { itemId: Id<"libraryItems">; tags: string[] }) {
  const setTags = useMutation(api.library.library.setTags);
  const [typed, setTyped] = useState("");
  async function save(next: string[]) {
    try {
      await setTags({ itemId, tags: next });
    } catch (caught) {
      toast.error(errorMessage(caught, "The tags could not be saved."));
    }
  }
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
      {tags.length > 0 && (
        <ul className="contents" aria-label="Tags">
          {tags.map((tag) => (
            <li
              key={tag}
              className="bg-muted flex items-center gap-1 rounded-md py-0.5 pr-1 pl-2 text-xs"
            >
              {tag}
              <button
                type="button"
                className="hover:bg-background rounded p-0.5"
                aria-label={`Remove the tag ${tag}`}
                onClick={() => void save(tags.filter((one) => one !== tag))}
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="min-w-32 flex-1"
        onSubmit={(event) => {
          event.preventDefault();
          const added = typed
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean);
          if (added.length === 0) return;
          setTyped("");
          void save([...tags, ...added]);
        }}
      >
        <Input
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder="Add a tag and press Enter"
          aria-label="Add a tag"
          className="h-8"
        />
      </form>
    </div>
  );
}

export function Title({ itemId, title }: { itemId: Id<"libraryItems">; title: string }) {
  const { editing, setEditing, field } = useRenameItem(itemId, title);
  if (editing !== null) {
    return (
      <input
        autoFocus
        {...field}
        aria-label="Name"
        className="focus-visible:ring-ring/50 bg-surface w-full rounded-md px-2 py-1 text-xl font-semibold tracking-tight outline-none focus-visible:ring-2"
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => setEditing(title)}
      className="hover:bg-surface -mx-2 rounded-md px-2 py-1 text-left text-xl font-semibold tracking-tight"
      aria-label={`Rename ${title}`}
    >
      {title}
    </button>
  );
}

export function RunMenu({ itemId, teamId }: { itemId: Id<"libraryItems">; teamId: string }) {
  const automations = useQuery(api.automations.automations.list, { organizationId: teamId });
  const runAutomation = useAction(api.library.library.runAutomation);
  const router = useRouter();
  const [running, setRunning] = useState(false);
  async function run(automationId: Id<"automations">, name: string) {
    setRunning(true);
    try {
      const runId = await runAutomation({ itemId, automationId });
      toast.success(`${name} is running on this file.`, {
        action: {
          label: "Open the run",
          onClick: () => router.push(`/automations/${automationId}/runs/${runId}`),
        },
      });
    } catch (caught) {
      toast.error(errorMessage(caught, "The automation could not start."));
    } finally {
      setRunning(false);
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" size="sm" disabled={running}>
          <Play />
          Run an automation
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-72 overflow-y-auto">
        <DropdownMenuLabel>Runs the published version</DropdownMenuLabel>
        {automations === undefined ? (
          <DropdownMenuItem disabled>Loading…</DropdownMenuItem>
        ) : automations.length === 0 ? (
          <DropdownMenuItem asChild>
            <Link href="/automations">Make an automation first</Link>
          </DropdownMenuItem>
        ) : (
          automations.map((automation) => (
            <DropdownMenuItem
              key={automation._id}
              onSelect={() => void run(automation._id, automation.name)}
            >
              {automation.name}
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Who a file is for: the team itself or one of its clients. Files an automation made for a
 * client come in set; this changes it, and files made from this one follow. Nothing shows
 * until the team has a client.
 */
export function ClientFact({
  itemId,
  teamId,
  client,
}: {
  itemId: Id<"libraryItems">;
  teamId: string;
  client: { _id: Id<"clients">; name: string } | null;
}) {
  const clients = useQuery(api.team.clients.list, { organizationId: teamId });
  const setClient = useMutation(api.library.library.setClient);
  if (!clients || clients.length === 0) return null;

  async function onChange(value: string) {
    try {
      await setClient({ itemId, clientId: value ? (value as Id<"clients">) : null });
    } catch (caught) {
      toast.error(errorMessage(caught, "That could not be changed."));
    }
  }

  return (
    <Fact label="Client">
      <PickList
        aria-label="Client"
        size="sm"
        className="max-w-44"
        value={client?._id ?? ""}
        onChange={(next) => void onChange(next)}
        options={[
          { value: "", label: "Your team" },
          ...clients.map((one) => ({ value: one._id, label: one.name })),
        ]}
      />
    </Fact>
  );
}

/** One row of the details: its name on the left, its value beside it. */
export function Fact({ label, id, children }: { label: string; id?: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground self-start py-1.5" id={id}>
        {label}
      </dt>
      <dd className="flex min-h-8 min-w-0 items-center">{children}</dd>
    </>
  );
}

const BROLL_USES = [
  { value: "auto", label: "When it looks like B-Roll" },
  { value: "yes", label: "Always" },
  { value: "no", label: "Never" },
] as const;

/** Whether Add B-Roll may lay this video over others, by hand or by how it looks. */
export function BrollUse({
  itemId,
  organizationId,
  broll,
}: {
  itemId: Id<"libraryItems">;
  organizationId: string;
  broll: {
    use: "auto" | "yes" | "no";
    looked: "working" | "ready" | "failed" | null;
    looksLike: boolean | null;
    usable: boolean;
  };
}) {
  const setUse = useMutation(api.library.broll.setUse);
  const note =
    broll.use !== "auto"
      ? broll.usable
        ? "Add B-Roll can use it as a cutaway."
        : "Add B-Roll leaves it out."
      : broll.looked === "ready"
        ? broll.looksLike
          ? "It has no talking face, so Add B-Roll can use it as a cutaway."
          : "It looks like someone talking, so Add B-Roll leaves it out."
        : broll.looked === "working"
          ? "Being looked at now."
          : "Not looked at yet. It will be shortly, by itself.";
  return (
    <Fact label="Use as B-Roll" id="broll-use-label">
      <div className="flex min-w-0 flex-col gap-1 py-1">
        <Select
          value={broll.use}
          onValueChange={(use) =>
            void setUse({ organizationId, itemId, use: use as "auto" | "yes" | "no" }).catch(
              (caught) => toast.error(errorMessage(caught, "That could not be changed.")),
            )
          }
        >
          <SelectTrigger size="sm" className="w-fit" aria-labelledby="broll-use-label">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {BROLL_USES.map((one) => (
              <SelectItem key={one.value} value={one.value}>
                {one.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-muted-foreground text-xs">{note}</p>
      </div>
    </Fact>
  );
}
