"use client";

import type { AgentToolAsk, AgentToolAskSetting } from "@takewon/automation-core";
import { Check, X } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { fieldLabel } from "@/lib/catalog";

/** What a person sends back about one use of a tool. */
export type ToolDecision = {
  edits?: Record<string, unknown>;
  reason?: string;
  /** For an approval that lets the reviewer fix the words: the words they fixed. */
  wordFixes?: { file: number; word: number; text: string }[];
};

function shown(value: unknown): string {
  if (value === null || value === undefined || value === "") return "Not set";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.map(String).join(", ");
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function names(list: string[]): string {
  if (list.length <= 2) return list.join(" and ");
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

/**
 * An Agent step waiting on a tool that asks first: what the agent wants to do, the
 * settings it chose (which the person may change), and Approve or Say No with a reason.
 */
export function AgentToolAskCard({
  ask,
  disabled,
  onDecide,
}: {
  ask: AgentToolAsk;
  disabled: boolean;
  onDecide: (approved: boolean, decision: ToolDecision) => void;
}) {
  const base = useId();
  const [edits, setEdits] = useState<Record<string, unknown>>({});
  const [sayingNo, setSayingNo] = useState(false);
  const [reason, setReason] = useState("");
  const valueOf = (setting: AgentToolAskSetting) =>
    setting.name in edits ? edits[setting.name] : setting.value;
  const set = (name: string, value: unknown) => setEdits((now) => ({ ...now, [name]: value }));

  return (
    <div className="flex flex-col gap-3" data-tool-ask>
      <p className="text-sm">
        The agent wants to use <span className="font-medium">{ask.title}</span>
        {ask.files.length > 0 && (
          <>
            {" "}
            on <span className="font-medium">{names(ask.files)}</span>
          </>
        )}
        .
      </p>

      {ask.settings.length > 0 && (
        <div className="flex flex-col gap-3">
          {ask.settings.map((setting) => {
            const id = `${base}-${setting.name}`;
            // A setting with no title of its own reads like the panel's: "video_crf" is "Video crf".
            const label = setting.label === setting.name ? fieldLabel(setting.name) : setting.label;
            if (!setting.mayChange) {
              return (
                <p key={setting.name} className="text-muted-foreground text-sm">
                  {label}: <span className="text-foreground">{shown(setting.value)}</span>
                </p>
              );
            }
            const value = valueOf(setting);
            return (
              <Field key={setting.name} className="gap-1.5">
                <FieldLabel htmlFor={id}>{label}</FieldLabel>
                {setting.choices.length > 0 ? (
                  <Select
                    value={value === null || value === undefined ? undefined : String(value)}
                    onValueChange={(next) => set(setting.name, next)}
                    disabled={disabled}
                  >
                    <SelectTrigger id={id} className="w-full sm:w-64">
                      <SelectValue placeholder="Pick one" />
                    </SelectTrigger>
                    <SelectContent>
                      {setting.choices.map((choice) => (
                        <SelectItem key={choice} value={choice}>
                          {choice}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : setting.type === "yes-no" ? (
                  <Switch
                    id={id}
                    checked={value === true}
                    onCheckedChange={(on) => set(setting.name, on)}
                    disabled={disabled}
                  />
                ) : (
                  <Input
                    id={id}
                    className="w-full sm:w-64"
                    inputMode={setting.type === "number" ? "decimal" : undefined}
                    value={value === null || value === undefined ? "" : shown(value)}
                    onChange={(event) => {
                      const typed = event.target.value;
                      set(
                        setting.name,
                        setting.type === "number" &&
                          typed.trim() !== "" &&
                          !Number.isNaN(Number(typed))
                          ? Number(typed)
                          : typed,
                      );
                    }}
                    disabled={disabled}
                  />
                )}
              </Field>
            );
          })}
        </div>
      )}

      {sayingNo ? (
        <Field className="gap-1.5">
          <FieldLabel htmlFor={`${base}-reason`}>Why Not</FieldLabel>
          <Textarea
            id={`${base}-reason`}
            className="max-w-xl"
            rows={2}
            placeholder="The agent reads this and finishes the job without the tool."
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            disabled={disabled}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => onDecide(false, reason.trim() ? { reason: reason.trim() } : {})}
            >
              <X />
              Say No
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => setSayingNo(false)}
            >
              Back
            </Button>
          </div>
        </Field>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={disabled}
            onClick={() => onDecide(true, Object.keys(edits).length ? { edits } : {})}
          >
            <Check />
            Approve
          </Button>
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => setSayingNo(true)}>
            <X />
            Say No
          </Button>
        </div>
      )}
    </div>
  );
}
