"use client";

import { api } from "@convex/_generated/api";
import {
  BUSINESS_ANSWER_MAX,
  BUSINESS_QUESTIONS,
  type Business,
  type BusinessKey,
} from "@takewon/automation-core";
import { useMutation, useQuery } from "convex/react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import { BUSINESS_WHY } from "@/components/onboarding/business-questions";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

/**
 * What the team said about its business while setting up, to read and change. It sits
 * first in Knowledge, since the agent reads it whenever it works for the team. Each box
 * shows the made-up example as its placeholder. Owners and admins change it.
 */
export function AboutYourBusiness() {
  const team = useActiveTeam();
  const saved = useQuery(api.business.get, { organizationId: team.id });
  const save = useMutation(api.business.save);
  const [typed, setTyped] = useState<Business>({});
  const [saving, setSaving] = useState(false);

  if (saved === undefined) {
    return <Skeleton className="h-72 w-full rounded-xl" aria-label="Loading your business" />;
  }
  const valueOf = (key: BusinessKey) => typed[key] ?? saved[key] ?? "";
  const changed = BUSINESS_QUESTIONS.some(({ key }) => valueOf(key) !== (saved[key] ?? ""));

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await save({
        organizationId: team.id,
        ...Object.fromEntries(BUSINESS_QUESTIONS.map(({ key }) => [key, valueOf(key)])),
      });
      setTyped({});
      toast.success("Saved. The agent reads it from the next message.");
    } catch (caught) {
      toast.error(errorMessage(caught, "Your answers could not be saved. Try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="about-your-business">
      <div className="flex flex-col gap-1">
        <h2 id="about-your-business" className="text-sm font-medium">
          About Your Business
        </h2>
        <p className="text-muted-foreground text-sm text-pretty">
          {BUSINESS_WHY}
          {!saved.canEdit && " Only a team owner or admin can change it."}
        </p>
      </div>
      <form onSubmit={onSubmit} className="bg-surface flex flex-col gap-5 rounded-xl p-5">
        {BUSINESS_QUESTIONS.map((question) => {
          const id = `about-business-${question.key}`;
          return (
            <div key={question.key} className="flex flex-col gap-2">
              <div className="flex flex-col gap-0.5">
                <label htmlFor={id} className="text-sm font-medium">
                  {question.title}
                </label>
                <span id={`${id}-hint`} className="text-muted-foreground text-xs text-pretty">
                  {question.hint}
                </span>
              </div>
              <Textarea
                id={id}
                value={valueOf(question.key)}
                placeholder={question.example}
                maxLength={BUSINESS_ANSWER_MAX}
                readOnly={!saved.canEdit}
                aria-describedby={`${id}-hint`}
                className="bg-background min-h-24"
                onChange={(event) => setTyped({ ...typed, [question.key]: event.target.value })}
              />
            </div>
          );
        })}
        {saved.canEdit && (
          <div className="flex gap-2">
            <Button type="submit" disabled={saving || !changed}>
              {saving ? "Saving" : "Save"}
            </Button>
            {changed && (
              <Button type="button" variant="ghost" onClick={() => setTyped({})}>
                Undo Changes
              </Button>
            )}
          </div>
        )}
      </form>
    </section>
  );
}
