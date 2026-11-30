"use client";

import { api } from "@convex/_generated/api";
import { recipeText } from "@takewon/automation-core";
import {
  builtinEntry,
  editStyleRecipe,
  KIND_LABELS,
  type StyleEntry,
} from "@takewon/style-library";
import { useQuery } from "convex/react";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { Skeleton } from "@/components/ui/skeleton";
import { useActiveTeam } from "@/lib/team-context";

import { entryHref, INPUT_WORDS, listWords, NEED_WORDS, ownerWord, PLACE_WORDS } from "./effects";
import { MakeDefault } from "./team-edit-style";

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h2 className="text-sm font-medium">{title}</h2>
      <div className="text-muted-foreground text-sm">{children}</div>
    </section>
  );
}

/** How a piece, transition or camera move is placed, in a sentence or two. */
function HowItShows({ body }: { body: Record<string, unknown> }) {
  const inputs = ((body.inputs as string[] | undefined) ?? []).map((one) => INPUT_WORDS[one]);
  const needs = ((body.needs as string[] | undefined) ?? []).map((one) => NEED_WORDS[one]);
  const place = PLACE_WORDS[String(body.place)] ?? null;
  const seconds = typeof body.seconds === "number" ? body.seconds : null;
  return (
    <Part title="How it shows">
      <p>
        {place && `${body.place === "full" ? "It fills" : "It sits at"} ${place}`}
        {seconds !== null && ` for about ${seconds} seconds`}
        {place || seconds !== null ? ". " : ""}
        {inputs.length > 0 ? `It is filled with ${listWords(inputs)}. ` : ""}
        {needs.length > 0 ? `It needs ${listWords(needs)}.` : ""}
      </p>
    </Part>
  );
}

/** The pieces a motion style uses, each linking to its own page. */
function StylePieces({ ids }: { ids: string[] }) {
  return (
    <Part title="Motion graphics it uses">
      <ul className="flex flex-wrap gap-1.5 pt-1">
        {ids.map((id) => (
          <li key={id}>
            <Link
              href={entryHref(id)}
              className="bg-muted hover:text-foreground rounded-md px-2 py-0.5 text-xs"
            >
              {builtinEntry(id)?.name ?? id}
            </Link>
          </li>
        ))}
      </ul>
    </Part>
  );
}

/** What each part of the edit looks like in an edit style, one line each. */
function EditStyleParts({ entry }: { entry: StyleEntry }) {
  const lines = recipeText(entry.name, editStyleRecipe(entry, builtinEntry), "normal")
    .split("\n")
    .slice(1);
  return (
    <Part title="What it does">
      <ul className="flex flex-col gap-0.5 pt-1">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="pt-2">
        Use it with the Edit In A Style step, or start from the Edit In A Style ready-made on the
        Automations page. Light and Strong make it gentler or harder.
      </p>
      <div className="pt-3">
        <MakeDefault entry={entry} />
      </div>
    </Part>
  );
}

function EntryPage({ entry, clients }: { entry: StyleEntry; clients: Record<string, string> }) {
  const placed = ["piece", "transition", "camera_move"].includes(entry.kind);
  const pieces = entry.kind === "motion_preset" ? (entry.body.pieces as string[]) : [];
  return (
    <article className="flex max-w-prose flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{entry.name}</h1>
        <p className="text-muted-foreground text-sm">
          {KIND_LABELS[entry.kind]} · {ownerWord(entry, clients)}
          {entry.status === "draft" && " · Waiting for approval"}
        </p>
      </div>
      <p className="text-base">{entry.summary}</p>
      <Part title="When to use it">{entry.whenToUse}</Part>
      {entry.whenNotTo && <Part title="When to leave it out">{entry.whenNotTo}</Part>}
      {placed && <HowItShows body={entry.body} />}
      {pieces.length > 0 && <StylePieces ids={pieces} />}
      {entry.kind === "edit_style" && <EditStyleParts entry={entry} />}
      <Part title="Use it">
        <p>
          Ask the agent, such as &ldquo;add {entry.name} to my automation&rdquo;. AI apps connected
          to Takewon find it as <code className="text-xs">{entry.id}</code>.
        </p>
      </Part>
    </article>
  );
}

/** One effect, style or kit, on its own page. */
export function EffectView() {
  const team = useActiveTeam();
  const id = useSearchParams().get("id") ?? "";
  const entry = useQuery(api.styleLibrary.get, { organizationId: team.id, id });
  const library = useQuery(api.styleLibrary.list, { organizationId: team.id });
  return (
    <div className="flex flex-col gap-4">
      <Link
        href="/effects"
        transitionTypes={["nav-back"]}
        className="text-muted-foreground hover:text-foreground flex w-fit items-center gap-1 text-sm"
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
        Effects
      </Link>
      {entry === undefined ? (
        <Skeleton className="h-48 max-w-prose rounded-xl" />
      ) : entry === null ? (
        <p className="text-muted-foreground max-w-prose rounded-xl bg-surface px-4 py-3 text-sm">
          This effect isn&apos;t in your team&apos;s library. It may have been removed.
        </p>
      ) : (
        <EntryPage entry={entry} clients={library?.clients ?? {}} />
      )}
    </div>
  );
}
