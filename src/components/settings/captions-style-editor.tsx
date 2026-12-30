"use client";

import {
  CAPTION_LOOKS,
  CAPTION_POSITIONS,
  type CaptionLook,
  captionProblems,
  type CaptionStyle,
  LOOK_WORDS,
  POSITION_WORDS,
} from "@takewon/automation-core";
import { ChevronRight, Trash2 } from "lucide-react";
import { useState } from "react";

import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { RadioGroup } from "@/components/ui/radio-group";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ReadableWarnings } from "@/components/brand/readable-warnings";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

/** The word effects that colour the word being said. */
const HIGHLIGHTS: string[] = ["highlight", "karaoke"];

/**
 * Changing one of the team's own styles: a still of it beside the few things people change
 * most, with the rest folded under More options. Colours that are hard to read on video
 * are flagged with a readable shade to use.
 */
export function StyleEditor({
  style,
  font,
  taken,
  canEdit,
  onChange,
  onRemove,
  onTry,
}: {
  style: CaptionStyle;
  font?: string;
  taken: string[];
  canEdit: boolean;
  onChange: (style: CaptionStyle) => void;
  onRemove: () => void;
  /** A change the pointer is on and not yet picked, played in the example beside. */
  onTry: (look: Partial<CaptionLook> | null) => void;
}) {
  const [name, setName] = useState(style.name);
  const look = style.look;
  const set = (next: Partial<CaptionLook>) => onChange({ ...style, look: { ...look, ...next } });
  const number = (key: keyof CaptionLook, value: string) =>
    set({ [key]: value === "" ? undefined : Number(value) } as Partial<CaptionLook>);
  const clash = taken.some((other) => other.toLowerCase() === name.trim().toLowerCase());
  const effect = look.style ?? "classic";
  const id = (part: string) => `caption-style-${part}`;

  return (
    <div
      aria-label={`Change ${style.name}`}
      role="group"
      className="bg-surface flex flex-col gap-6 rounded-xl p-5 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <LookField
          label="Name"
          htmlFor={id("name")}
          problem={clash ? "Another style has this name." : null}
        >
          <Input
            id={id("name")}
            value={name}
            maxLength={40}
            disabled={!canEdit}
            autoComplete="off"
            onChange={(event) => setName(event.target.value)}
            onBlur={() => {
              const trimmed = name.trim();
              if (trimmed && !clash && trimmed !== style.name)
                onChange({ ...style, name: trimmed });
              else setName(style.name);
            }}
          />
        </LookField>
        <div className="grid gap-4 sm:grid-cols-2">
          <LookField label="Word Effect" htmlFor={id("effect")}>
            <Select
              value={effect}
              disabled={!canEdit}
              onValueChange={(value) => set({ style: value as CaptionLook["style"] })}
              onOpenChange={(isOpen) => {
                if (!isOpen) onTry(null);
              }}
            >
              <SelectTrigger id={id("effect")} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CAPTION_LOOKS.map((kind) => (
                  <SelectItem key={kind} value={kind} onFocus={() => onTry({ style: kind })}>
                    {LOOK_WORDS[kind].name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </LookField>
          <ColourField
            label="Highlight Colour"
            id={id("word")}
            value={look.word_color}
            fallback="#FFFF00"
            disabled={
              !canEdit ||
              effect === "classic" ||
              effect === "word_by_word" ||
              effect === "underline"
            }
            onChange={(word_color) => set({ word_color })}
          />
        </div>
        <ReadableWarnings
          problems={captionProblems(look).filter(
            (problem) => problem.field !== "word_color" || HIGHLIGHTS.includes(effect),
          )}
          disabled={!canEdit}
          onUse={(field, color) => set({ [field]: color })}
        />
        <LookField label="Position">
          <RadioGroup
            value={look.position ?? "bottom_center"}
            onValueChange={(position) =>
              set({ position: position as (typeof CAPTION_POSITIONS)[number] })
            }
            disabled={!canEdit}
            orientation="horizontal"
            aria-label="Position"
            className="flex h-9 items-stretch gap-0.5 rounded-[11px] bg-foreground/[0.055] p-[3px]"
          >
            {CAPTION_POSITIONS.map((position) => {
              const on = (look.position ?? "bottom_center") === position;
              return (
                <RadioGroupPrimitive.Item
                  key={position}
                  value={position}
                  onPointerEnter={() => onTry({ position })}
                  onPointerLeave={() => onTry(null)}
                  onFocus={() => onTry({ position })}
                  onBlur={() => onTry(null)}
                  className={cn(
                    "text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 flex-1 rounded-lg px-3 text-sm font-medium outline-none transition-[color,background-color,box-shadow] focus-visible:ring-3",
                    on &&
                      "bg-background text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.06),0_1px_1px_rgb(0_0_0/0.04)]",
                  )}
                >
                  {POSITION_WORDS[position]}
                </RadioGroupPrimitive.Item>
              );
            })}
          </RadioGroup>
        </LookField>
        <label className="flex items-center gap-2 text-sm font-medium">
          <Switch
            checked={Boolean(look.all_caps)}
            disabled={!canEdit}
            onCheckedChange={(all_caps) => set({ all_caps })}
          />
          All Capitals
        </label>
        <label className="flex items-center gap-2 text-sm font-medium">
          <Switch
            checked={Boolean(look.box)}
            disabled={!canEdit}
            onCheckedChange={(box) => set({ box })}
          />
          On a Box
        </label>
        <label className="flex items-center gap-2 text-sm font-medium">
          <Switch
            checked={Boolean(look.pop)}
            disabled={!canEdit}
            onCheckedChange={(pop) => set({ pop })}
          />
          Pop in
        </label>

        <Collapsible>
          <CollapsibleTrigger className="group text-muted-foreground hover:text-foreground flex items-center gap-1.5 rounded-md py-1 text-sm font-medium outline-none focus-visible:underline">
            <ChevronRight
              className="size-4 transition-transform group-data-[state=open]:rotate-90"
              aria-hidden="true"
            />
            More options
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="grid gap-4 pt-3 sm:grid-cols-2">
              <LookField
                label="Font"
                htmlFor={id("font")}
                hint={font ? `Blank uses your brand font, ${font}.` : undefined}
              >
                <Input
                  id={id("font")}
                  value={look.font_family ?? ""}
                  placeholder={font ?? "Arial"}
                  maxLength={80}
                  disabled={!canEdit}
                  autoComplete="off"
                  onChange={(event) => set({ font_family: event.target.value || undefined })}
                />
              </LookField>
              <LookField label="Text Size" htmlFor={id("size")} hint="Pixels on a 1080p video.">
                <Input
                  id={id("size")}
                  type="number"
                  min={8}
                  max={400}
                  value={look.font_size ?? ""}
                  disabled={!canEdit}
                  onChange={(event) => number("font_size", event.target.value)}
                />
              </LookField>
              <LookField label="Words per Line" htmlFor={id("words")}>
                <Input
                  id={id("words")}
                  type="number"
                  min={1}
                  max={20}
                  value={look.max_words_per_line ?? ""}
                  disabled={!canEdit || effect === "word_by_word"}
                  onChange={(event) => number("max_words_per_line", event.target.value)}
                />
              </LookField>
              <ColourField
                label="Text Colour"
                id={id("line")}
                value={look.line_color}
                fallback="#FFFFFF"
                disabled={!canEdit}
                onChange={(line_color) => set({ line_color })}
              />
              {look.box && (
                <ColourField
                  label="Box Colour"
                  id={id("box-colour")}
                  value={look.box_color}
                  fallback="#000000"
                  disabled={!canEdit}
                  onChange={(box_color) => set({ box_color })}
                />
              )}
              <ColourField
                label="Outline Colour"
                id={id("outline-colour")}
                value={look.outline_color}
                fallback="#000000"
                disabled={!canEdit}
                onChange={(outline_color) => set({ outline_color })}
              />
              <div className="grid grid-cols-2 gap-3">
                <LookField label="Outline" htmlFor={id("outline")}>
                  <Input
                    id={id("outline")}
                    type="number"
                    min={0}
                    max={20}
                    value={look.outline_width ?? ""}
                    disabled={!canEdit}
                    onChange={(event) => number("outline_width", event.target.value)}
                  />
                </LookField>
                <LookField label="Shadow" htmlFor={id("shadow")}>
                  <Input
                    id={id("shadow")}
                    type="number"
                    min={0}
                    max={20}
                    value={look.shadow_offset ?? ""}
                    disabled={!canEdit}
                    onChange={(event) => number("shadow_offset", event.target.value)}
                  />
                </LookField>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium">
                <Switch
                  checked={Boolean(look.bold)}
                  disabled={!canEdit}
                  onCheckedChange={(bold) => set({ bold })}
                />
                Bold
              </label>
            </div>
          </CollapsibleContent>
        </Collapsible>

        {canEdit && (
          <div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-muted-foreground -ml-2"
              onClick={onRemove}
            >
              <Trash2 />
              Remove style
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function LookField({
  label,
  htmlFor,
  hint,
  problem,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  problem?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-sm font-medium">
          {label}
        </label>
      ) : (
        <span className="text-sm font-medium">{label}</span>
      )}
      {children}
      {(problem || hint) && (
        <span className={cn("text-xs", problem ? "text-destructive" : "text-muted-foreground")}>
          {problem ?? hint}
        </span>
      )}
    </div>
  );
}

function ColourField({
  label,
  id,
  value,
  fallback,
  disabled,
  onChange,
}: {
  label: string;
  id: string;
  value: string | undefined;
  fallback: string;
  disabled: boolean;
  onChange: (value: string | undefined) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const hex = /^#[0-9A-Fa-f]{6}$/;
  return (
    <LookField label={label} htmlFor={id}>
      <div className={cn("flex items-center gap-2", disabled && "opacity-60")}>
        <input
          type="color"
          aria-label={`${label}, picker`}
          value={value ?? fallback}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value.toUpperCase())}
          className="size-9 shrink-0 cursor-pointer rounded-md bg-transparent p-0.5 disabled:cursor-default"
        />
        <Input
          id={id}
          value={typed ?? value ?? ""}
          placeholder={fallback}
          maxLength={7}
          disabled={disabled}
          autoComplete="off"
          className="font-mono uppercase"
          onChange={(event) => {
            const next = event.target.value.trim();
            setTyped(next);
            if (next === "") onChange(undefined);
            else if (hex.test(next)) onChange(next.toUpperCase());
          }}
          onBlur={() => setTyped(null)}
        />
      </div>
    </LookField>
  );
}
