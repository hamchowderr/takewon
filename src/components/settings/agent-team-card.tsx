"use client";

import { api } from "@convex/_generated/api";
import {
  MAX_SKILL_DESCRIPTION_CHARS,
  MAX_SKILL_INSTRUCTIONS_CHARS,
  MAX_TEAM_INSTRUCTIONS_CHARS,
  MAX_TEAM_SKILLS,
  MAX_VERSION_NOTE_CHARS,
  sameTeamAgent,
  skillName,
  type TeamAgentContent,
  type TeamSkill,
} from "@takewon/automation-core";
import { useMutation, useQuery } from "convex/react";
import { History, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import { SettingsSection } from "./settings-shell";

const EMPTY_SKILL: TeamSkill = { name: "", description: "", instructions: "" };

function when(at: number) {
  return new Date(at).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Settings → Agent → Instructions And Skills: the team's own agent. What it is told for
 * this team and the skills it can load, edited as a draft and published as numbered
 * versions; any earlier version can be put back. Tools and what it asks first stay the
 * same for every team, so nothing here can make it do more.
 */
export function AgentTeamCard() {
  const team = useActiveTeam();
  const agent = useQuery(api.teamAgent.get, { organizationId: team.id });
  if (!agent) {
    return (
      <div className="flex flex-col gap-3" aria-label="Loading the team's agent">
        <Skeleton className="h-4 w-64" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }
  // Keyed on what is saved, so a publish or a restore elsewhere starts the editor afresh.
  const key = `${agent.published ?? 0}:${agent.draftAt ?? 0}`;
  return <Editor key={key} agent={agent} />;
}

type Loaded = NonNullable<ReturnType<typeof useQuery<typeof api.teamAgent.get>>>;

function Editor({ agent }: { agent: Loaded }) {
  const team = useActiveTeam();
  const saveDraft = useMutation(api.teamAgent.saveDraft);
  const publish = useMutation(api.teamAgent.publish);
  const discardDraft = useMutation(api.teamAgent.discardDraft);
  const restore = useMutation(api.teamAgent.restore);
  // What this person typed and has not saved; null shows what is saved.
  const [typed, setTyped] = useState<TeamAgentContent | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const shown = typed ?? agent.content;
  const unsaved = typed !== null && !sameTeamAgent(typed, agent.content);
  const canPublish = agent.hasDraft || unsaved;
  const { canEdit } = agent;

  const change = (next: Partial<TeamAgentContent>) => setTyped({ ...shown, ...next });
  const changeSkill = (index: number, next: Partial<TeamSkill>) =>
    change({
      skills: shown.skills.map((skill, at) => (at === index ? { ...skill, ...next } : skill)),
    });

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

  const onSaveDraft = () =>
    run(
      () => saveDraft({ organizationId: team.id, content: shown }),
      "Draft saved. The agent still uses the published version.",
      "The draft could not be saved. Try again.",
    );

  const onPublish = () =>
    run(
      async () => {
        if (unsaved) await saveDraft({ organizationId: team.id, content: shown });
        await publish({ organizationId: team.id, note: note || undefined });
      },
      "Published. The agent uses it from the next message.",
      "This could not be published. Try again.",
    );

  const onDiscard = () =>
    run(
      () => discardDraft({ organizationId: team.id }),
      "Draft thrown away.",
      "The draft could not be thrown away. Try again.",
    );

  const onRestore = (number: number) =>
    run(
      () => restore({ organizationId: team.id, number }),
      `Version ${number} is in the draft. Publish it to use it.`,
      "That version could not be put back. Try again.",
    );

  const status = canPublish
    ? agent.published
      ? `Unpublished changes. The agent uses version ${agent.published} until you publish.`
      : "Not published yet. The agent uses your house rules from Setup until you publish."
    : agent.published
      ? `The agent uses version ${agent.published}.`
      : "Nothing published yet.";

  return (
    <div className="flex flex-col gap-12">
      <SettingsSection
        title="Instructions"
        description="What your team's agent should always do or never do. Anyone can still ask for something different in a chat, and nothing here changes which tools it has or what it asks before doing."
      >
        <Field>
          <FieldLabel htmlFor="team-instructions" className="sr-only">
            Instructions
          </FieldLabel>
          <Textarea
            id="team-instructions"
            rows={6}
            maxLength={MAX_TEAM_INSTRUCTIONS_CHARS}
            value={shown.instructions}
            onChange={(event) => change({ instructions: event.target.value })}
            disabled={!canEdit}
            placeholder={
              "Captions in our brand colour, never all capitals.\nClips no longer than 45 seconds.\nAlways add an approval step before anything goes out."
            }
          />
          <FieldDescription className="tabular-nums">
            {shown.instructions.length} / {MAX_TEAM_INSTRUCTIONS_CHARS}
          </FieldDescription>
        </Field>
      </SettingsSection>

      <SettingsSection
        title="Skills"
        description="Know-how the agent loads only when a job needs it, such as how your team writes hooks. It reads each skill's When To Use on every message to decide."
      >
        {shown.skills.length === 0 && (
          <p className="text-muted-foreground text-sm">No skills of your own yet.</p>
        )}
        <ul aria-label="Your team's skills" className="flex flex-col gap-4">
          {shown.skills.map((skill, index) => (
            <li key={index} className="bg-surface flex flex-col gap-4 rounded-xl p-4">
              <FieldGroup className="gap-4">
                <Field orientation="responsive">
                  <FieldContent>
                    <FieldLabel htmlFor={`skill-name-${index}`}>Name</FieldLabel>
                    <FieldDescription>Lowercase words joined by hyphens.</FieldDescription>
                  </FieldContent>
                  <Input
                    id={`skill-name-${index}`}
                    className="sm:w-64"
                    value={skill.name}
                    onChange={(event) => changeSkill(index, { name: event.target.value })}
                    onBlur={() => changeSkill(index, { name: skillName(skill.name) })}
                    disabled={!canEdit}
                    placeholder="hook-ideas"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor={`skill-when-${index}`}>When To Use</FieldLabel>
                  <Input
                    id={`skill-when-${index}`}
                    maxLength={MAX_SKILL_DESCRIPTION_CHARS}
                    value={skill.description}
                    onChange={(event) => changeSkill(index, { description: event.target.value })}
                    disabled={!canEdit}
                    placeholder="Use when someone asks for hooks for a clip."
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor={`skill-what-${index}`}>What To Do</FieldLabel>
                  <Textarea
                    id={`skill-what-${index}`}
                    rows={4}
                    maxLength={MAX_SKILL_INSTRUCTIONS_CHARS}
                    value={skill.instructions}
                    onChange={(event) => changeSkill(index, { instructions: event.target.value })}
                    disabled={!canEdit}
                    placeholder="Write three hooks under eight words each. Start with a question."
                  />
                </Field>
              </FieldGroup>
              {canEdit && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="self-start"
                  onClick={() => change({ skills: shown.skills.filter((_, at) => at !== index) })}
                >
                  <Trash2 />
                  Remove {skill.name || "this skill"}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {canEdit && shown.skills.length < MAX_TEAM_SKILLS && (
          <Button
            type="button"
            variant="outline"
            className="self-start"
            onClick={() => change({ skills: [...shown.skills, EMPTY_SKILL] })}
          >
            <Plus />
            Add Skill
          </Button>
        )}
      </SettingsSection>

      <SettingsSection title="Publish">
        <p className="text-sm" role="status">
          {status}
        </p>
        {canEdit ? (
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="team-agent-note">What changed</FieldLabel>
              <Input
                id="team-agent-note"
                maxLength={MAX_VERSION_NOTE_CHARS}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Shorter clips for TikTok"
                disabled={!canPublish}
              />
              <FieldDescription>Optional. Shown in the history.</FieldDescription>
            </Field>
            <Field orientation="horizontal" className="flex-wrap">
              <Button type="button" disabled={busy || !canPublish} onClick={onPublish}>
                Publish
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy || !unsaved}
                onClick={onSaveDraft}
              >
                Save Draft
              </Button>
              {unsaved && (
                <Button type="button" variant="ghost" onClick={() => setTyped(null)}>
                  Undo changes
                </Button>
              )}
              {agent.hasDraft && !unsaved && (
                <Button type="button" variant="ghost" disabled={busy} onClick={onDiscard}>
                  Throw Away Draft
                </Button>
              )}
            </Field>
          </FieldGroup>
        ) : (
          <FieldDescription>Only a team owner or admin can change this.</FieldDescription>
        )}
      </SettingsSection>

      <SettingsSection
        title="History"
        description="Every version your team published. Putting one back fills the draft with it; nothing changes for the agent until you publish."
      >
        {agent.versions.length === 0 ? (
          <p className="text-muted-foreground text-sm">No versions yet.</p>
        ) : (
          <ul aria-label="Versions" className="flex flex-col gap-3">
            {agent.versions.map((version) => (
              <li key={version.number} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <History aria-hidden="true" className="text-muted-foreground size-4" />
                <span className="text-sm font-medium">Version {version.number}</span>
                {version.number === agent.published && <Badge variant="secondary">In use</Badge>}
                <span className="text-muted-foreground text-sm">
                  {version.byName}, {when(version.at)}
                  {version.skills > 0 &&
                    `, ${version.skills} skill${version.skills === 1 ? "" : "s"}`}
                </span>
                {version.note && <span className="text-sm text-pretty">{version.note}</span>}
                {canEdit && version.number !== agent.published && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="ml-auto"
                    disabled={busy}
                    onClick={() => onRestore(version.number)}
                  >
                    Put Back Version {version.number}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </SettingsSection>
    </div>
  );
}
