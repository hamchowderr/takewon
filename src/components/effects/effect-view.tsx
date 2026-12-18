"use client";

import { api } from "@convex/_generated/api";
import { recipeText } from "@takewon/automation-core";
import {
  builtinEntry,
  editStyleRecipe,
  KIND_LABELS,
  PREVIEW_SECONDS,
  previewPlan,
  type StyleEntry,
} from "@takewon/style-library";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/catalog";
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

type Preview = FunctionReturnType<typeof api.style.stylePreviews.latest>;

/** What the preview shows: loading, drawing, the finished video, or nothing yet. */
function PreviewPicture({
  preview,
  working,
  name,
}: {
  preview: Preview | undefined;
  working: boolean;
  name: string;
}) {
  if (preview === undefined) return <Skeleton className="aspect-video w-full rounded-xl" />;
  if (working) {
    return (
      <div className="bg-surface flex aspect-video w-full flex-col items-center justify-center gap-1 rounded-xl px-6 text-center">
        <p className="text-sm font-medium">Drawing it on your video</p>
        <p className="text-muted-foreground text-sm">
          {preview?.sourceName ? `${PREVIEW_SECONDS} seconds of ${preview.sourceName}. ` : ""}
          This takes about a minute.
        </p>
      </div>
    );
  }
  if (preview?.status !== "ready" || !preview.videoUrl) return null;
  return (
    <video
      key={preview.videoUrl}
      src={preview.videoUrl}
      controls
      loop
      playsInline
      preload="metadata"
      className="aspect-video w-full rounded-xl bg-black object-contain"
      aria-label={`${name} on ${preview.sourceName}`}
    />
  );
}

/** The line beside the preview button. */
export function previewNote(preview: Preview | undefined, old: boolean): string {
  if (old) return "This effect changed since this preview.";
  if (preview?.status === "ready") return `On ${PREVIEW_SECONDS} seconds of ${preview.sourceName}.`;
  return `Drawn on ${PREVIEW_SECONDS} seconds of your newest video.`;
}

/**
 * The effect drawn on a few seconds of the team's newest video. Kinds that cannot be
 * previewed yet, and effects that need pictures, show nothing.
 */
function EffectPreview({ entry }: { entry: StyleEntry }) {
  const team = useActiveTeam();
  const preview = useQuery(api.style.stylePreviews.latest, {
    organizationId: team.id,
    id: entry.id,
  });
  const make = useMutation(api.style.stylePreviews.make);
  const [asking, setAsking] = useState(false);
  if (!previewPlan(entry, "https://check.example").ok) return null;

  const start = async () => {
    setAsking(true);
    try {
      await make({ organizationId: team.id, id: entry.id });
    } catch (caught) {
      toast.error(errorMessage(caught, "The preview could not be started. Try again."));
    } finally {
      setAsking(false);
    }
  };
  const working = asking || preview?.status === "working";
  const ready = preview?.status === "ready";
  const old = ready && preview.version !== entry.version;

  return (
    <section className="flex flex-col gap-2" aria-label="Preview">
      <PreviewPicture preview={preview} working={working} name={entry.name} />
      {preview?.status === "failed" && preview.error && (
        <p className="text-destructive text-sm">{preview.error}</p>
      )}
      {!working && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant={ready && !old ? "outline" : "default"} size="sm" onClick={start}>
            {ready ? "Preview it again" : "Preview it on your video"}
          </Button>
          <span className="text-muted-foreground text-xs">{previewNote(preview, old)}</span>
        </div>
      )}
    </section>
  );
}

/**
 * A draft the agent wrote waits here: a team owner or admin approves it for the team (a
 * draft just for one person is theirs to approve), and it can be deleted instead.
 */
function DraftBar({ entry }: { entry: StyleEntry }) {
  const team = useActiveTeam();
  const router = useRouter();
  const manager = useQuery(api.style.styleLibrary.canApprove, { organizationId: team.id });
  const approve = useMutation(api.style.styleLibrary.approve);
  const discard = useMutation(api.style.styleLibrary.discard);
  const [busy, setBusy] = useState(false);
  const own = entry.owner.level === "profile";
  const mayApprove = own || manager === true;
  // An edit style has no preview yet, and is drafted by the agent or copied from a video.
  const editStyle = entry.kind === "edit_style";
  const who = editStyle ? "This edit style is a draft" : "The agent drafted this";
  const look = editStyle ? "Read what it does" : "Preview it";

  const act = async (what: "approve" | "delete") => {
    setBusy(true);
    try {
      if (what === "approve") {
        await approve({ organizationId: team.id, id: entry.id });
        toast.success(`${entry.name} is in your library.`);
      } else {
        await discard({ organizationId: team.id, id: entry.id });
        toast.success(`${entry.name} was deleted.`);
        router.push("/effects");
      }
    } catch (caught) {
      toast.error(errorMessage(caught, "That did not work. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Waiting for approval"
      className="bg-surface flex flex-wrap items-center gap-3 rounded-xl px-4 py-3"
    >
      <p className="text-muted-foreground min-w-0 flex-1 text-sm">
        {own
          ? `${who}${editStyle ? "" : " for you"}. ${look}, then approve it to use it.`
          : mayApprove
            ? `${who}. ${look}, then approve it for the team.`
            : `${who}. A team owner or admin approves it before the team uses it.`}
      </p>
      {mayApprove && (
        <Button size="sm" disabled={busy} onClick={() => act("approve")}>
          Approve
        </Button>
      )}
      <Button size="sm" variant="outline" disabled={busy} onClick={() => act("delete")}>
        Delete
      </Button>
    </section>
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
    <article className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{entry.name}</h1>
        <p className="text-muted-foreground text-sm">
          {KIND_LABELS[entry.kind]} · {ownerWord(entry, clients)}
          {entry.status === "draft" && " · Waiting for approval"}
        </p>
        <p className="max-w-prose pt-1 text-base">{entry.summary}</p>
      </div>
      {entry.status === "draft" && <DraftBar entry={entry} />}
      {/* The preview and what it is for take the wide column; the facts sit beside them. */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-6">
          <EffectPreview entry={entry} />
          <section aria-label="About it" className="bg-surface flex flex-col gap-4 rounded-xl p-5">
            <Part title="When to use it">{entry.whenToUse}</Part>
            {entry.whenNotTo && <Part title="When to leave it out">{entry.whenNotTo}</Part>}
            {pieces.length > 0 && <StylePieces ids={pieces} />}
            {entry.kind === "edit_style" && <EditStyleParts entry={entry} />}
          </section>
        </div>
        <aside
          aria-label="Details"
          className="bg-surface flex flex-col gap-4 rounded-xl p-5 lg:sticky lg:top-6"
        >
          {placed && <HowItShows body={entry.body} />}
          <Part title="Use it">
            <p>
              Ask the agent, such as &ldquo;add {entry.name} to my automation&rdquo;. AI apps
              connected to takewon find it as <code className="text-xs break-all">{entry.id}</code>.
            </p>
          </Part>
        </aside>
      </div>
    </article>
  );
}

/** One effect, style or kit, on its own page. */
export function EffectView() {
  const team = useActiveTeam();
  const id = useSearchParams().get("id") ?? "";
  const entry = useQuery(api.style.styleLibrary.get, { organizationId: team.id, id });
  const library = useQuery(api.style.styleLibrary.list, { organizationId: team.id });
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
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <Skeleton className="aspect-video rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
        </div>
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
