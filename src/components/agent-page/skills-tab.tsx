"use client";

import type { TeamSkill } from "@takewon/automation-core";
import { BookOpen, MessageCircle, Search, Wrench } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import { AgentEmpty, AgentList, AgentRow } from "./agent-rows";
import type { TryFocus } from "./try-it-panel";
import { type LoadedAgent } from "./types";

import { Library, LibraryCheck } from "./skills-library";
import { OneSkill } from "./skills-one";
import { ChangeMark, checkWords } from "./skills-parts";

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

  const own = agent.content.skills;
  const addButtons = agent.canEdit && (
    <>
      <Button variant="secondary" onClick={() => setView({ kind: "library" })}>
        <Search />
        Add From Library
      </Button>
      <Button variant="secondary" onClick={() => onFocus({ kind: "make" })}>
        <MessageCircle />
        Ask takewon To Make One
      </Button>
    </>
  );

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-sm font-medium">Your team&apos;s skills</h2>
            <p className="text-muted-foreground text-sm text-pretty">
              Know-how the agent loads only when a job needs it, picked by each one&apos;s When To
              Use.
            </p>
          </div>
          {own.length > 0 && addButtons && <div className="flex flex-wrap gap-2">{addButtons}</div>}
        </div>
        {own.length === 0 ? (
          <AgentEmpty icon={<BookOpen />} title="No skills of your own yet" actions={addButtons}>
            Tell takewon how your team does something, such as how you write hooks, and it makes a
            skill of it.
          </AgentEmpty>
        ) : (
          <AgentList label="Your team's skills">
            {own.map((skill) => {
              const state = agent.skills.find((s) => s.name === skill.name);
              return (
                <AgentRow
                  key={skill.name}
                  icon={<BookOpen />}
                  name={skill.name}
                  line={skillLine(skill, state?.checking ?? false)}
                  trailing={<ChangeMark change={state?.change ?? null} />}
                  onOpen={() => {
                    setView({ kind: "skill", name: skill.name });
                    onFocus({ kind: "change", skill: skill.name });
                  }}
                />
              );
            })}
          </AgentList>
        )}
        {agent.removed.length > 0 && (
          <p className="text-muted-foreground text-sm">
            Taken out in the draft: {agent.removed.join(", ")}.
          </p>
        )}
      </section>

      {builtIn.length > 0 && (
        <section className="flex flex-col gap-1">
          <h2 className="text-muted-foreground text-sm font-medium">
            takewon&apos;s own, the same for every team
          </h2>
          <AgentList label="takewon's own skills">
            {builtIn.map((skill) => (
              <AgentRow
                key={skill.name}
                icon={<Wrench />}
                name={skill.name}
                line={skill.description}
              />
            ))}
          </AgentList>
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
