"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { ChevronRight, Contact, FileText, Plus } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ItemList, ItemRow, LIST_ROW, MetaLine } from "@/components/ui/item-list";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";

import { AboutYourBusiness } from "./about-your-business";
import { DefaultPlatforms } from "./default-platforms";
import { day } from "./types";

/** What the agent server lists (packages/agent takewon/agent-knowledge.ts). */
export type AgentKnowledge = {
  team: Array<{
    path: string;
    name: string;
    description: string | null;
    addedBy: string | null;
    updatedAt: number;
  }>;
  clients: Array<{ clientId: string; pages: number; hasBrief: boolean }>;
};

type State =
  | { status: "loading" }
  | { status: "ready"; knowledge: AgentKnowledge }
  | { status: "unreachable" };

/** The pages the agent searches before working for the team or one of its clients. */
export function KnowledgeTab() {
  const team = useActiveTeam();
  const members = useQuery(api.teams.members, { organizationId: team.id });
  const clients = useQuery(api.clients.list, { organizationId: team.id });
  const [state, setState] = useState<State>({ status: "loading" });
  const [adding, setAdding] = useState(false);

  // Bumped after a page is added, so the list is read again.
  const [reads, setReads] = useState(0);
  useEffect(() => {
    let live = true;
    readKnowledge().then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, [reads]);
  const load = () => setReads((n) => n + 1);

  const nameOf = (userId: string | null) =>
    userId ? (members?.find((m) => m.userId === userId)?.name ?? "someone on the team") : null;
  const clientName = (id: string) => clients?.find((c) => c._id === id)?.name ?? "A client";

  return (
    <div className="flex flex-col gap-6">
      <AboutYourBusiness />
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-medium">What the agent reads</h2>
          {!adding && (
            <Button variant="secondary" onClick={() => setAdding(true)}>
              <Plus />
              Add Page
            </Button>
          )}
        </div>
        <p className="text-muted-foreground text-sm text-pretty">
          Pages it searches before working for your team or a client. It offers to add one when
          someone tells it how you like things done.
        </p>
      </div>

      {adding && (
        <AddPage
          onDone={(added) => {
            setAdding(false);
            if (added) load();
          }}
        />
      )}

      {state.status === "loading" ? (
        <div className="flex flex-col gap-2" aria-label="Loading what the agent reads">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
      ) : state.status === "unreachable" ? (
        <p className={cn(LIST_ROW, "text-muted-foreground text-sm")}>
          The agent could not be reached just now, so its pages cannot be shown. Try again in a
          minute.
        </p>
      ) : (
        <>
          <section className="flex flex-col gap-3">
            <h3 className="text-muted-foreground text-sm">Your team</h3>
            {state.knowledge.team.length === 0 ? (
              <p className={cn(LIST_ROW, "text-muted-foreground text-sm text-pretty")}>
                No pages yet. Add one for anything everyone should do the same way, such as how you
                write titles or the music you use.
              </p>
            ) : (
              <ItemList label="Your team's pages">
                {state.knowledge.team.map((page) => {
                  const who = nameOf(page.addedBy);
                  return (
                    <ItemRow
                      key={page.path}
                      name={page.name}
                      icon={<FileText strokeWidth={1.5} aria-hidden="true" />}
                      meta={
                        <MetaLine>
                          {who
                            ? `Added by ${who}, ${day(page.updatedAt)}`
                            : `Added by the agent, ${day(page.updatedAt)}`}
                        </MetaLine>
                      }
                    />
                  );
                })}
              </ItemList>
            )}
          </section>
          {state.knowledge.clients.length > 0 && (
            <section className="flex flex-col gap-3">
              <h3 className="text-muted-foreground text-sm">Clients</h3>
              <ItemList label="Clients' pages">
                {state.knowledge.clients.map((client) => (
                  <ItemRow
                    key={client.clientId}
                    name={clientName(client.clientId)}
                    href={`/clients/${client.clientId}`}
                    icon={<Contact strokeWidth={1.5} aria-hidden="true" />}
                    meta={<MetaLine>{clientLine(client)}</MetaLine>}
                    badges={
                      <ChevronRight className="text-muted-foreground size-4" aria-hidden="true" />
                    }
                  />
                ))}
              </ItemList>
            </section>
          )}
        </>
      )}
      <DefaultPlatforms />
    </div>
  );
}

async function readKnowledge(): Promise<State> {
  try {
    const response = await fetch("/api/agent-knowledge", { cache: "no-store" });
    if (!response.ok) throw new Error(String(response.status));
    return { status: "ready", knowledge: (await response.json()) as AgentKnowledge };
  } catch {
    return { status: "unreachable" };
  }
}

/** "Brief, and 2 pages". */
export function clientLine(client: { pages: number; hasBrief: boolean }): string {
  const pages = client.pages === 1 ? "1 page" : `${client.pages} pages`;
  if (client.hasBrief) return client.pages ? `Brief, and ${pages}` : "Brief";
  return client.pages ? pages.charAt(0).toUpperCase() + pages.slice(1) : "No pages yet";
}

function AddPage({ onDone }: { onDone: (added: boolean) => void }) {
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await fetch("/api/agent-knowledge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, body }),
      });
      if (!response.ok) {
        const said = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(said?.error ?? "The page could not be kept.");
      }
      toast.success("Page added. The agent reads it from the next message.");
      onDone(true);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "The page could not be kept.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      className={cn(LIST_ROW, "flex flex-col gap-3")}
      aria-label="Add a page"
    >
      <Input
        autoFocus
        aria-label="Page name"
        placeholder="How we write titles"
        value={name}
        maxLength={120}
        onChange={(event) => setName(event.target.value)}
      />
      <Textarea
        aria-label="What it says"
        placeholder="Titles are under 60 characters, start with the result, and never use all capitals."
        value={body}
        maxLength={20000}
        onChange={(event) => setBody(event.target.value)}
        className="min-h-32"
      />
      <div className="flex gap-2">
        <Button type="submit" disabled={saving || !name.trim() || !body.trim()}>
          {saving ? "Adding" : "Add Page"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => onDone(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
