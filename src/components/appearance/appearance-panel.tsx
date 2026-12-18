"use client";

import { api } from "@convex/_generated/api";
import type { OptimisticLocalStore } from "convex/browser";
import { useMutation } from "convex/react";
import { Check, Moon, PanelRightClose, RotateCcw, Shuffle, Sun } from "lucide-react";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { type ReactNode, useEffect, useRef } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ACCENTS,
  type Appearance,
  COLOR_OPTIONS,
  DEFAULT_APPEARANCE,
  FOLD_OPTIONS,
  FONT_OPTIONS,
  HEADING_OPTIONS,
  LAYOUT_OPTIONS,
  MODE_OPTIONS,
  RADIUS_OPTIONS,
  randomAppearance,
  SCALE_OPTIONS,
  SIDEBAR_OPTIONS,
} from "@/lib/appearance";
import { cn } from "@/lib/utils";

import { useAppearance } from "./use-appearance";

/** Whether the check on a swatch is dark, as text on that color is. */
function darkMark(color: Appearance["color"], mode: Appearance["mode"]) {
  if (color === "default") return mode === "dark";
  return ACCENTS[color][3] === "dark";
}

/** Neutral is the app's own accent: near black in light, near white in dark (globals.css). */
function swatchOf(option: (typeof COLOR_OPTIONS)[number], mode: Appearance["mode"]) {
  return option.value === "default" && mode === "dark" ? "oklch(0.922 0 0)" : option.swatch;
}

type Change = { [K in keyof Appearance]?: string } & { reset?: boolean };

/** The page changes the moment a choice is picked; the account catches up behind it. */
export function showAtOnce(store: OptimisticLocalStore, { reset, ...change }: Change) {
  const look = store.getQuery(api.team.profiles.appearance, {});
  if (look === undefined) return;
  store.setQuery(
    api.team.profiles.appearance,
    {},
    reset ? DEFAULT_APPEARANCE : ({ ...look, ...change } as Appearance),
  );
}

const isDefault = (look: Appearance) =>
  (Object.keys(DEFAULT_APPEARANCE) as (keyof Appearance)[]).every(
    (setting) => look[setting] === DEFAULT_APPEARANCE[setting],
  );

/**
 * How the app looks for the person signed in: accent color, fonts, size, corners, page
 * width and how the menu looks and folds. It sits beside the page, so every change shows
 * on the real page as it is made. Kept on their account.
 */
export function AppearancePanel({ onClose }: { onClose: () => void }) {
  const look = useAppearance();
  const save = useMutation(api.team.profiles.setAppearance).withOptimisticUpdate(showAtOnce);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);

  const change = (next: Change) =>
    save(next).catch(() => {
      toast.error("Your look wasn't saved. Check your connection and try again.");
    });
  // Random and Reset change everything at once, so they can be taken back.
  const changeAll = (next: Change, message: string) => {
    const before = look;
    void change(next);
    toast.info(message, { action: { label: "Undo", onClick: () => void change(before) } });
  };
  const color = COLOR_OPTIONS.find((option) => option.value === look.color);

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      onKeyDown={(event) => {
        // An open font list closes itself first; Escape again closes the panel.
        if (event.key === "Escape" && !event.defaultPrevented) onClose();
      }}
    >
      <header className="flex h-16 shrink-0 items-center gap-1 px-4">
        <h2
          ref={title}
          tabIndex={-1}
          className="min-w-0 flex-1 truncate text-base font-semibold outline-none"
        >
          Appearance
        </h2>
        <Button variant="ghost" size="icon" className="-mr-2 size-8" onClick={onClose}>
          <PanelRightClose />
          <span className="sr-only">Close Appearance</span>
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pb-4">
        <Setting label="Color Mode" id="look-mode">
          <Segmented
            aria-labelledby="look-mode"
            value={look.mode}
            options={MODE_OPTIONS.map((option) => ({
              value: option.value,
              label: (
                <>
                  {option.value === "dark" ? (
                    <Moon aria-hidden="true" />
                  ) : (
                    <Sun aria-hidden="true" />
                  )}
                  {option.label}
                </>
              ),
            }))}
            onValueChange={(mode) => change({ mode })}
            itemClassName="[&_svg]:size-4"
          />
        </Setting>

        <Setting label="Theme Color" value={color?.label} id="look-color">
          <RadioGroupPrimitive.Root
            aria-labelledby="look-color"
            value={look.color}
            onValueChange={(value) => change({ color: value })}
            className="grid grid-cols-6 gap-2"
          >
            {COLOR_OPTIONS.map((option) => (
              <RadioGroupPrimitive.Item
                key={option.value}
                value={option.value}
                aria-label={option.label}
                title={option.label}
                className="group flex h-9 items-center justify-center rounded-full outline-none"
              >
                <span
                  className="ring-offset-sidebar group-focus-visible:ring-ring/50 group-data-[state=checked]:ring-foreground/60 group-hover:ring-foreground/20 flex size-8 items-center justify-center rounded-full ring-offset-2 transition-shadow group-hover:ring-2 group-focus-visible:ring-3 group-data-[state=checked]:ring-2"
                  style={{ background: swatchOf(option, look.mode) }}
                >
                  <Check
                    aria-hidden="true"
                    className={cn(
                      "size-4 opacity-0 group-data-[state=checked]:opacity-100",
                      darkMark(option.value, look.mode) ? "text-black/80" : "text-white",
                    )}
                  />
                </span>
              </RadioGroupPrimitive.Item>
            ))}
          </RadioGroupPrimitive.Root>
        </Setting>

        <Setting label="Font" id="look-font">
          <FontSelect
            labelledBy="look-font"
            value={look.font}
            options={FONT_OPTIONS}
            onChange={(font) => change({ font })}
          />
        </Setting>

        <Setting label="Heading Font" id="look-heading">
          <FontSelect
            labelledBy="look-heading"
            value={look.heading}
            options={HEADING_OPTIONS}
            onChange={(heading) => change({ heading })}
          />
        </Setting>

        <Setting label="Scale" id="look-scale">
          <Segmented
            aria-labelledby="look-scale"
            value={look.scale}
            options={SCALE_OPTIONS}
            onValueChange={(scale) => change({ scale })}
          />
        </Setting>

        <Setting label="Corners" id="look-radius">
          <RadioGroupPrimitive.Root
            aria-labelledby="look-radius"
            value={look.radius}
            onValueChange={(radius) => change({ radius })}
            className="grid grid-cols-3 gap-2"
          >
            {RADIUS_OPTIONS.map((option) => (
              <RadioGroupPrimitive.Item
                key={option.value}
                value={option.value}
                className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 data-[state=checked]:bg-background data-[state=checked]:text-foreground bg-foreground/[0.055] flex flex-col items-center gap-1.5 rounded-lg py-2.5 text-xs font-medium transition-[color,background-color,box-shadow] outline-none focus-visible:ring-3 data-[state=checked]:shadow-[0_1px_2px_rgb(0_0_0/0.06),0_1px_1px_rgb(0_0_0/0.04)]"
              >
                {/* The corner this choice draws, at its own size. */}
                <span
                  aria-hidden="true"
                  className="size-5 border-t-2 border-l-2 border-current"
                  style={{ borderTopLeftRadius: option.corner }}
                />
                {option.label}
              </RadioGroupPrimitive.Item>
            ))}
          </RadioGroupPrimitive.Root>
        </Setting>

        <Setting label="Content Layout" id="look-layout">
          <Segmented
            aria-labelledby="look-layout"
            value={look.layout}
            options={LAYOUT_OPTIONS}
            onValueChange={(layout) => change({ layout })}
          />
        </Setting>

        <Setting label="Sidebar Style" id="look-sidebar">
          <Segmented
            aria-labelledby="look-sidebar"
            value={look.sidebar}
            options={SIDEBAR_OPTIONS}
            onValueChange={(sidebar) => change({ sidebar })}
          />
        </Setting>

        <Setting label="Folded Sidebar" id="look-fold">
          <Segmented
            aria-labelledby="look-fold"
            value={look.fold}
            options={FOLD_OPTIONS}
            onValueChange={(fold) => change({ fold })}
          />
        </Setting>
      </div>

      <footer className="flex shrink-0 gap-2 px-4 pt-2 pb-4">
        <Button
          variant="ghost"
          className="flex-1"
          onClick={() => changeAll({ ...randomAppearance(), mode: look.mode }, "New look picked")}
        >
          <Shuffle />
          Random
        </Button>
        <Button
          variant="outline"
          className="flex-1"
          disabled={isDefault(look)}
          onClick={() => changeAll({ reset: true }, "Look reset")}
        >
          <RotateCcw />
          Reset
        </Button>
      </footer>
    </div>
  );
}

function Setting({
  label,
  value,
  id,
  children,
}: {
  label: string;
  value?: string;
  id: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <h3
        id={id}
        className="text-muted-foreground flex items-baseline justify-between gap-2 text-sm font-medium"
      >
        {label}
        {value && <span className="text-foreground font-normal">{value}</span>}
      </h3>
      {children}
    </section>
  );
}

function FontSelect<T extends string>({
  labelledBy,
  value,
  options,
  onChange,
}: {
  labelledBy: string;
  value: T;
  options: readonly { value: T; label: string; css: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as T)}>
      <SelectTrigger aria-labelledby={labelledBy} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            <span style={{ fontFamily: option.css }} className="truncate">
              {option.label}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
