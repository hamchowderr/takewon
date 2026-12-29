"use client";

import type { ReadProblem } from "@takewon/automation-core";
import { TriangleAlert } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/**
 * Colours that are hard to read, each with the nearest shade that reads and a button that
 * uses it. Nothing shows when every colour reads.
 */
export function ReadableWarnings({
  problems,
  onUse,
  disabled,
  className,
}: {
  problems: ReadProblem[];
  onUse: (field: string, color: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  if (problems.length === 0) return null;
  return (
    <div className={className} aria-label="Hard to read" role="group">
      <div className="flex flex-col gap-2">
        {problems.map((problem) => (
          <Alert key={`${problem.field}:${problem.against}`} className="items-center">
            <TriangleAlert className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="text-pretty">{problem.message}</span>
              {!disabled && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onUse(problem.field, problem.suggestion)}
                >
                  <span
                    aria-hidden="true"
                    className="inline-block size-3 rounded-sm"
                    style={{ backgroundColor: problem.suggestion }}
                  />
                  Use {problem.suggestion}
                </Button>
              )}
            </AlertDescription>
          </Alert>
        ))}
      </div>
    </div>
  );
}
