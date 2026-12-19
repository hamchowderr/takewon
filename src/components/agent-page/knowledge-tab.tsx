"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { Contact, FileText, Plus } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useActiveTeam } from "@/lib/team-context";

import { AboutYourBusiness } from "./about-your-business";
import { AgentEmpty, AgentList, AgentRow } from "./agent-rows";
import { DefaultPlatforms } from "./default-platforms";
import { day } from "./types";

/** What the agent server lists (packages/agent takewon/agent-knowledge.ts). */
type AgentKnowledge = {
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
  const members = useQuery(api.team.teams.members, { organizationId: team.id });
  const clients = useQuery(api.team.clients.list, { organizationId: team.id });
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
    <div className="flex max-w-3xl flex-col gap-10">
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
        <div className="flex flex-col gap-4" aria-label="Loading what the agent reads">
          {[0, 1].map((row) => (
            <div key={row} className="flex items-center gap-3">
              <Skeleton className="size-8 rounded-lg" />
              <Skeleton className="h-4 w-64" />
            </div>
          ))}
        </div>
      ) : state.status === "unreachable" ? (
        <p className="text-muted-foreground text-sm">
          The agent could not be reached just now, so its pages cannot be shown. Try again in a
          minute.
        </p>
      ) : (
        <>
          <section className="flex flex-col gap-1">
            <h3 className="text-muted-foreground text-sm font-medium">Your team</h3>
            {state.knowledge.team.length === 0 ? (
              <AgentEmpty icon={<FileText />} title="No pages yet">
                Add one for anything everyone should do the same way, such as how you write titles
                or the music you use.
              </AgentEmpty>
            ) : (
              <AgentList label="Your team's pages">
                {state.knowledge.team.map((page) => {
                  const who = nameOf(page.addedBy);
                  return (
                    <AgentRow
                      key={page.path}
                      icon={<FileText />}
                      name={page.name}
                      line={`Added by ${who ?? "the agent"}, ${day(page.updatedAt)}`}
                    />
                  );
                })}
              </AgentList>
            )}
          </section>
          {state.knowledge.clients.length > 0 && (
            <section className="flex flex-col gap-1">
              <h3 className="text-muted-foreground text-sm font-medium">Clients</h3>
              <AgentList label="Clients' pages">
                {state.knowledge.clients.map((client) => (
                  <AgentRow
                    key={client.clientId}
                    icon={<Contact />}
                    name={clientName(client.clientId)}
                    href={`/clients/${client.clientId}`}
                    line={clientLine(client)}
                  />
                ))}
              </AgentList>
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
    <form onSubmit={onSubmit} className="flex flex-col gap-3" aria-label="Add a page">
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
