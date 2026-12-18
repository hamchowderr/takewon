"use client";

import type { SkillCheck } from "@takewon/automation-core";
import { ArrowLeft, CircleCheck, ShieldX, TriangleAlert } from "lucide-react";

export function checkWords(check: SkillCheck | undefined, checking: boolean): string {
  if (checking || !check) return "being checked";
  if (check.level === "blocked") return "blocked by the check";
  if (check.level === "warnings") {
    const warnings = check.findings.filter((f) => f.severity === "warning").length;
    return `checked, ${warnings === 1 ? "1 warning" : `${warnings} warnings`}`;
  }
  return "checked, no problems found";
}

/** A skill the draft adds or changes, said in words beside it. */
export function ChangeMark({ change }: { change: "new" | "changed" | null }) {
  if (!change) return null;
  return (
    <span className="text-amber-700 dark:text-amber-400">
      {change === "new" ? "New" : "Changed"}
    </span>
  );
}

export function BackTo({ label, onBack }: { label: string; onBack: () => void }) {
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

/** What the skill check found, one row each. */
export function Findings({ check }: { check: SkillCheck }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">What takewon checked</h3>
      <ul aria-label="What takewon checked" className="flex flex-col gap-2">
        {check.findings.map((finding) => (
          <li
            key={`${finding.title}:${finding.detail}`}
            className="flex items-start gap-3 py-1 text-sm"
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
