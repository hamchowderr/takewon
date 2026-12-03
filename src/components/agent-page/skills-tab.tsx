"use client";

import { api } from "@convex/_generated/api";
import type { SkillCheck, TeamSkill } from "@takewon/automation-core";
import { useAction, useMutation } from "convex/react";
import {
  ArrowLeft,
  BadgeCheck,
  ChevronRight,
  CircleCheck,
  MessageCircle,
  Plus,
  Search,
  ShieldX,
  Trash2,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ItemBadge, ItemList, ItemRow, LIST_ROW, MetaLine } from "@/components/ui/item-list";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";

import type { TryFocus } from "./try-it-panel";
import { day, type LoadedAgent } from "./types";

type View =
  | { kind: "list" }
  | { kind: "skill"; name: string }
  | { kind: "library" }
  | { kind: "check"; source: string; skillId: string };

/**
 * The team's skills, and Takewon's own. Nobody writes a skill by hand: Takewon makes and
 * changes them in the chat on the right, and skills from the skills.sh library come in
 * only after the skill check.
 */
export function SkillsTab({
  agent,
  builtIn,
  onFocus,
}: {
  agent: LoadedAgent;
  builtIn: Array<{ name: string; description: string }>;
  onFocus: (focus: TryFocus) => void;
}) {
  const [view, setView] = useState<View>({ kind: "list" });
  const back = () => {
    setView({ kind: "list" });
    onFocus({ kind: "try" });
  };

  if (view.kind === "skill") {
    const skill = agent.content.skills.find((s) => s.name === view.name);
    if (skill) {
      const state = agent.skills.find((s) => s.name === skill.name);
      return (
        <OneSkill
          skill={skill}
          change={state?.change ?? null}
          checking={state?.checking ?? false}
          canEdit={agent.canEdit}
          onBack={back}
          onFocus={onFocus}
        />
      );
    }
  }
  if (view.kind === "library") {
    return (
      <Library
        onBack={back}
        onOpen={(source, skillId) => setView({ kind: "check", source, skillId })}
      />
    );
  }
  if (view.kind === "check") {
    return (
      <LibraryCheck
        source={view.source}
        skillId={view.skillId}
        canEdit={agent.canEdit}
        onBack={() => setView({ kind: "library" })}
        onAdded={(name) => setView({ kind: "skill", name })}
      />
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-medium">Your team&apos;s skills</h2>
          {agent.canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setView({ kind: "library" })}>
                <Search />
                Add From Library
              </Button>
              <Button variant="secondary" onClick={() => onFocus({ kind: "make" })}>
                <MessageCircle />
                Ask takewon To Make One
              </Button>
            </div>
          )}
        </div>
        <p className="text-muted-foreground text-sm text-pretty">
          Know-how the agent loads only when a job needs it. It reads each one&apos;s When To Use on
          every message to decide.
        </p>
        {agent.content.skills.length === 0 ? (
          <p className={cn(LIST_ROW, "text-muted-foreground text-sm text-pretty")}>
            No skills of your own yet. Tell takewon how your team does something, such as how you
            write hooks, and it makes a skill of it.
          </p>
        ) : (
          <ItemList label="Your team's skills">
            {agent.content.skills.map((skill) => {
              const state = agent.skills.find((s) => s.name === skill.name);
              return (
                <ItemRow
                  key={skill.name}
                  name={skill.name}
                  onOpen={() => {
                    setView({ kind: "skill", name: skill.name });
                    onFocus({ kind: "change", skill: skill.name });
                  }}
                  meta={<MetaLine>{skillLine(skill, state?.checking ?? false)}</MetaLine>}
                  badges={
                    <>
                      <ChangeBadge change={state?.change ?? null} />
                      <ChevronRight className="text-muted-foreground size-4" aria-hidden="true" />
                    </>
                  }
                />
              );
            })}
          </ItemList>
        )}
        {agent.removed.length > 0 && (
          <p className="text-muted-foreground text-sm">
            Taken out in the draft: {agent.removed.join(", ")}.
          </p>
        )}
      </section>

      {builtIn.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-muted-foreground text-sm">
            takewon&apos;s own, the same for every team
          </h2>
          <ItemList label="takewon's own skills">
            {builtIn.map((skill) => (
              <ItemRow
                key={skill.name}
                name={skill.name}
                icon={<Wrench strokeWidth={1.5} aria-hidden="true" />}
                meta={<MetaLine className="line-clamp-2">{skill.description}</MetaLine>}
                badges={<ItemBadge>Built in</ItemBadge>}
              />
            ))}
          </ItemList>
        </section>
      )}
    </div>
  );
}

/** A skill's line under its name: from the library and its check, or when to use it. */
function skillLine(skill: TeamSkill, checking: boolean): string {
  const check = checkWords(skill.check, checking);
  if (skill.source?.kind === "library") return `From the library · ${check}`;
  return skill.description;
}

function checkWords(check: SkillCheck | undefined, checking: boolean): string {
  if (checking || !check) return "being checked";
  if (check.level === "blocked") return "blocked by the check";
  if (check.level === "warnings") {
    const warnings = check.findings.filter((f) => f.severity === "warning").length;
    return `checked, ${warnings === 1 ? "1 warning" : `${warnings} warnings`}`;
  }
  return "checked, no problems found";
}

function ChangeBadge({ change }: { change: "new" | "changed" | null }) {
  if (!change) return null;
  return (
    <ItemBadge className="bg-amber-100 text-amber-900">
      {change === "new" ? "New" : "Changed"}
    </ItemBadge>
  );
}

function BackTo({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className="text-muted-foreground hover:text-foreground flex w-fit items-center gap-2 text-sm"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      {label}
    </button>
  );
}

/** Where a skill came from, who made it and what the check said. */
function origin(skill: TeamSkill, checking: boolean): string {
  const source = skill.source;
  const check = checkWords(skill.check, checking);
  if (source?.kind === "library") {
    return `From ${source.repo ?? "the library"} on skills.sh, added by ${source.byName || "someone on the team"}, ${day(source.at)} · ${check}`;
  }
  if (source?.kind === "chat") {
    return `Made by takewon from a chat with ${source.byName}, ${day(source.at)} · ${check}`;
  }
  return check.charAt(0).toUpperCase() + check.slice(1);
}

function OneSkill({
  skill,
  change,
  checking,
  canEdit,
  onBack,
  onFocus,
}: {
  skill: TeamSkill;
  change: "new" | "changed" | null;
  checking: boolean;
  canEdit: boolean;
  onBack: () => void;
  onFocus: (focus: TryFocus) => void;
}) {
  const team = useActiveTeam();
  const remove = useMutation(api.teamAgent.removeSkill);
  const accept = useMutation(api.teamAgent.acceptWarnings);
  const [busy, setBusy] = useState(false);
  const needsAccepting = skill.check?.level === "warnings" && !skill.accepted && !checking;

  async function run(work: () => Promise<unknown>, done: string, failed: string) {
    setBusy(true);
    try {
      await work();
      toast.success(done);
      return true;
    } catch (caught) {
      toast.error(errorMessage(caught, failed));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="flex flex-col gap-6" aria-label={skill.name}>
      <BackTo label="Skills" onBack={onBack} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="font-medium">{skill.name}</h2>
          <p className="text-muted-foreground text-sm text-pretty">{origin(skill, checking)}</p>
        </div>
        <ChangeBadge change={change} />
      </div>

      <section className="flex flex-col gap-1.5">
        <h3 className="text-sm font-medium">When It Is Used</h3>
        <p className="text-sm whitespace-pre-wrap">{skill.description}</p>
      </section>
      <section className="flex flex-col gap-1.5">
        <h3 className="text-sm font-medium">What It Does</h3>
        <p className="text-sm whitespace-pre-wrap">{skill.instructions}</p>
      </section>
      {(skill.references?.length ?? 0) > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-sm font-medium">Pages It Brings</h3>
          <ul className="text-muted-foreground text-sm">
            {skill.references?.map((ref) => (
              <li key={ref.path}>{ref.path}</li>
            ))}
          </ul>
        </section>
      )}
      {skill.license && <p className="text-muted-foreground text-sm">Licence: {skill.license}</p>}

      {skill.check && !checking && skill.check.level !== "passed" && (
        <Findings check={skill.check} />
      )}

      {canEdit && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {needsAccepting && (
              <Button
                disabled={busy}
                onClick={() =>
                  run(
                    () => accept({ organizationId: team.id, name: skill.name }),
                    "Warnings accepted. It can be published now.",
                    "The warnings could not be accepted. Try again.",
                  )
                }
              >
                Accept Warnings
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => onFocus({ kind: "change", skill: skill.name })}
            >
              <MessageCircle />
              Ask takewon To Change It
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={async () => {
                const done = await run(
                  () => remove({ organizationId: team.id, name: skill.name }),
                  `${skill.name} is out of the draft.`,
                  "It could not be removed. Try again.",
                );
                if (done) onBack();
              }}
            >
              <Trash2 />
              Remove
            </Button>
          </div>
          <p className="text-muted-foreground text-sm text-pretty">
            Nobody writes skills by hand. Tell takewon what to change in the chat on the right; it
            updates the draft, the check runs again, and you try it before publishing.
          </p>
        </div>
      )}
    </article>
  );
}

/** What the skill check found, one row each. */
function Findings({ check }: { check: SkillCheck }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">What takewon checked</h3>
      <ul aria-label="What takewon checked" className="flex flex-col gap-2">
        {check.findings.map((finding) => (
          <li
            key={`${finding.title}:${finding.detail}`}
            className={cn(LIST_ROW, "flex items-start gap-3 text-sm")}
          >
            {finding.severity === "ok" ? (
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Fine" />
            ) : finding.severity === "warning" ? (
              <TriangleAlert
                className="mt-0.5 size-4 shrink-0 text-amber-600"
                aria-label="Warning"
              />
            ) : (
              <ShieldX className="text-destructive mt-0.5 size-4 shrink-0" aria-label="Blocked" />
            )}
            <span className="text-pretty">
              <span className="font-medium">{finding.title}.</span> {finding.detail}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

type Hit = {
  source: string;
  skillId: string;
  name: string;
  description: string;
  installs: number;
  level: "passed" | "warnings" | "blocked" | null;
  warnings: number;
};

/** Search skills.sh; each result already says what Takewon's check made of it. */
function Library({
  onBack,
  onOpen,
}: {
  onBack: () => void;
  onOpen: (source: string, skillId: string) => void;
}) {
  const team = useActiveTeam();
  const search = useAction(api.teamAgent.searchSkills);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (query.trim().length < 2) return;
    setBusy(true);
    try {
      setHits(await search({ organizationId: team.id, query }));
    } catch (caught) {
      toast.error(errorMessage(caught, "The library could not be searched. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <BackTo label="Skills" onBack={onBack} />
      <div className="flex flex-col gap-1">
        <h2 className="font-medium">Add From Library</h2>
        <p className="text-muted-foreground text-sm text-pretty">
          Skills people share on skills.sh. takewon checks each one before it can come in: its
          instructions and pages are copied, its scripts never are.
        </p>
      </div>
      <form onSubmit={onSubmit} className="flex gap-2" role="search">
        <Input
          aria-label="Search the library"
          placeholder="Captions, hooks, thumbnails…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Button type="submit" disabled={busy || query.trim().length < 2}>
          {busy ? <Spinner /> : <Search />}
          Search
        </Button>
      </form>
      {busy && !hits && <Skeleton className="h-16 w-full rounded-xl" />}
      {hits && hits.length === 0 && (
        <p className={cn(LIST_ROW, "text-muted-foreground text-sm")}>Nothing found for that.</p>
      )}
      {hits && hits.length > 0 && (
        <>
          <p className="text-muted-foreground text-sm text-pretty">
            Not added yet. Open one to read it and what the check found, then add it to your draft.
          </p>
          <ItemList label="Library skills">
            {hits.map((hit) => (
              <ItemRow
                key={`${hit.source}/${hit.skillId}`}
                name={hit.name}
                onOpen={() => onOpen(hit.source, hit.skillId)}
                openLabel={`See ${hit.name}`}
                meta={
                  <>
                    {hit.description && (
                      <p className="text-muted-foreground line-clamp-2 text-[0.8125rem] leading-5 text-pretty">
                        {hit.description}
                      </p>
                    )}
                    <MetaLine>
                      {hit.source}
                      {hit.installs ? `${hit.installs.toLocaleString()} installs` : null}
                    </MetaLine>
                  </>
                }
                badges={
                  <>
                    <LevelBadge level={hit.level} warnings={hit.warnings} />
                    <ChevronRight className="text-muted-foreground size-4" aria-hidden="true" />
                  </>
                }
              />
            ))}
          </ItemList>
        </>
      )}
    </div>
  );
}

function LevelBadge({ level, warnings }: { level: Hit["level"]; warnings: number }) {
  // The check's verdict, said as one: on its own "1 warning" read like a state of the team.
  if (level === "passed") return <ItemBadge dot="green">Check passed</ItemBadge>;
  if (level === "warnings") {
    return (
      <ItemBadge dot="amber">
        {warnings === 1 ? "Check: 1 warning" : `Check: ${warnings} warnings`}
      </ItemBadge>
    );
  }
  if (level === "blocked") return <ItemBadge dot="red">Blocked by the check</ItemBadge>;
  return <ItemBadge dot="grey">Not checked yet</ItemBadge>;
}

type Preview = { skill: TeamSkill & { check: SkillCheck }; leftOut: string[] };

/** One library skill, fully checked, before it can be added. */
function LibraryCheck({
  source,
  skillId,
  canEdit,
  onBack,
  onAdded,
}: {
  source: string;
  skillId: string;
  canEdit: boolean;
  onBack: () => void;
  onAdded: (name: string) => void;
}) {
  const team = useActiveTeam();
  const preview = useAction(api.teamAgent.previewSkill);
  const add = useAction(api.teamAgent.addFromLibrary);
  const [read, setRead] = useState<Preview | null | "failed">(null);
  const [showSkill, setShowSkill] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    preview({ organizationId: team.id, source, skillId })
      .then((found) => {
        if (live) setRead(found as Preview);
      })
      .catch((caught) => {
        if (!live) return;
        toast.error(errorMessage(caught, "That skill could not be read. Try again."));
        setRead("failed");
      });
    return () => {
      live = false;
    };
  }, [preview, team.id, source, skillId]);

  if (read === null) {
    return (
      <div className="flex flex-col gap-4" aria-label="Checking the skill">
        <BackTo label="Library" onBack={onBack} />
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    );
  }
  if (read === "failed") {
    return (
      <div className="flex flex-col gap-4">
        <BackTo label="Library" onBack={onBack} />
        <p className="text-muted-foreground text-sm">That skill could not be read.</p>
      </div>
    );
  }

  const { skill, leftOut } = read;
  const { check } = skill;
  const warnings = check.findings.filter((f) => f.severity === "warning").length;
  const blocked = check.level === "blocked";

  async function onAdd() {
    setBusy(true);
    try {
      const name = await add({
        organizationId: team.id,
        source,
        skillId,
        acceptWarnings: warnings > 0,
      });
      toast.success(`${name} is in the draft. Try it, then publish.`);
      onAdded(name);
    } catch (caught) {
      toast.error(errorMessage(caught, "The skill could not be added. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="flex flex-col gap-6" aria-label={skill.name}>
      <BackTo label="Library" onBack={onBack} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="font-medium">{skill.name}</h2>
          <p className="text-muted-foreground text-sm">{source} on skills.sh</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <p className="tabular-nums">
            <span className="text-3xl font-semibold">{check.score}</span>
            <span className="text-muted-foreground text-sm"> / 100 risk</span>
          </p>
          <span
            className={cn(
              "rounded-lg px-2 py-0.5 text-xs font-medium",
              blocked
                ? "bg-destructive/10 text-destructive"
                : warnings
                  ? "bg-amber-100 text-amber-900"
                  : "bg-emerald-100 text-emerald-900",
            )}
          >
            {blocked
              ? "High risk, can't be added"
              : warnings
                ? `Low risk, ${warnings === 1 ? "1 warning" : `${warnings} warnings`}`
                : "Low risk, no problems found"}
          </span>
        </div>
      </div>

      {blocked ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Why it was blocked</h3>
          <Findings
            check={{ ...check, findings: check.findings.filter((f) => f.severity !== "ok") }}
          />
        </section>
      ) : (
        <Findings check={check} />
      )}
      {check.registry && (
        <p className={cn(LIST_ROW, "flex items-center gap-3 text-sm")}>
          <BadgeCheck className="text-muted-foreground size-4" aria-hidden="true" />
          <span>
            <span className="font-medium">skills.sh&apos;s own check:</span>{" "}
            {check.registry === "passed" ? "passed." : "flagged."}
          </span>
        </p>
      )}
      {leftOut.length > 0 && (
        <p className="text-muted-foreground text-sm text-pretty">Left out: {leftOut.join(", ")}.</p>
      )}

      {showSkill && (
        <section className={cn(LIST_ROW, "flex flex-col gap-3 text-sm")}>
          <div>
            <h3 className="font-medium">When It Is Used</h3>
            <p className="whitespace-pre-wrap">{skill.description}</p>
          </div>
          <div>
            <h3 className="font-medium">What It Does</h3>
            <p className="whitespace-pre-wrap">{skill.instructions}</p>
          </div>
        </section>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && !blocked && (
            <Button disabled={busy} onClick={onAdd}>
              <Plus />
              {warnings ? "Accept Warnings And Add To Draft" : "Add To Draft"}
            </Button>
          )}
          <Button
            variant="ghost"
            onClick={() => setShowSkill((shown) => !shown)}
            aria-expanded={showSkill}
          >
            Read The Skill
          </Button>
        </div>
        <p className="text-muted-foreground text-sm text-pretty">
          {blocked
            ? "A blocked skill can't be added by anyone, owners included."
            : canEdit
              ? "It goes into the draft, so you can try it before anyone else gets it."
              : "Only owners and admins can add skills and accept warnings."}
        </p>
      </div>
    </article>
  );
}
