"use client";

import { api } from "@convex/_generated/api";
import type { SkillCheck, TeamSkill } from "@takewon/automation-core";
import { useAction } from "convex/react";
import {
  BadgeCheck,
  BookOpen,
  CircleCheck,
  Plus,
  Search,
  ShieldX,
  TriangleAlert,
} from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";

import { AgentList, AgentRow } from "./agent-rows";

import { BackTo, Findings } from "./skills-parts";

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
export function Library({
  onBack,
  onOpen,
}: {
  onBack: () => void;
  onOpen: (source: string, skillId: string) => void;
}) {
  const team = useActiveTeam();
  const search = useAction(api.agent.teamAgent.searchSkills);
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
        <p className="text-muted-foreground text-sm">Nothing found for that.</p>
      )}
      {hits && hits.length > 0 && (
        <>
          <p className="text-muted-foreground text-sm text-pretty">
            Not added yet. Open one to read it and what the check found, then add it to your draft.
          </p>
          <AgentList label="Library skills">
            {hits.map((hit) => (
              <AgentRow
                key={`${hit.source}/${hit.skillId}`}
                icon={<BookOpen />}
                name={hit.name}
                onOpen={() => onOpen(hit.source, hit.skillId)}
                openLabel={`See ${hit.name}`}
                line={[
                  hit.description || hit.source,
                  hit.installs ? `${hit.installs.toLocaleString()} installs` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                trailing={<LevelMark level={hit.level} warnings={hit.warnings} />}
              />
            ))}
          </AgentList>
        </>
      )}
    </div>
  );
}

function LevelMark({ level, warnings }: { level: Hit["level"]; warnings: number }) {
  // The check's verdict, said as one: on its own "1 warning" read like a state of the team.
  const [icon, words] =
    level === "passed"
      ? [<CircleCheck key="i" className="size-4 text-emerald-600" />, "Check passed"]
      : level === "warnings"
        ? [
            <TriangleAlert key="i" className="size-4 text-amber-600" />,
            warnings === 1 ? "Check: 1 warning" : `Check: ${warnings} warnings`,
          ]
        : level === "blocked"
          ? [<ShieldX key="i" className="text-destructive size-4" />, "Blocked by the check"]
          : [null, "Not checked yet"];
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      {icon}
      {words}
    </span>
  );
}

type Preview = { skill: TeamSkill & { check: SkillCheck }; leftOut: string[] };

/** One library skill, fully checked, before it can be added. */
export function LibraryCheck({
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
  const preview = useAction(api.agent.teamAgent.previewSkill);
  const add = useAction(api.agent.teamAgent.addFromLibrary);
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
        <p className="flex items-center gap-3 text-sm">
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
        <section className="flex flex-col gap-3 text-sm">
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
