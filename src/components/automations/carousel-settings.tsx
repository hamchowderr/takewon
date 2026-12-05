"use client";

import {
  type AutomationNode,
  CAROUSEL_NODE_MAX,
  carouselNodeSettings,
  MIN_CAROUSEL_SLIDES,
} from "@takewon/automation-core";
import { CAROUSEL_LAYOUTS, CAROUSEL_SIZES, type CarouselLayout } from "@takewon/step-catalog";

import { RadioGroup as RadioGroupPrimitive } from "radix-ui";
import { RadioGroup } from "@/components/ui/radio-group";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { NumberBox, setOrClear } from "./moments-settings";

type NodeContent = Omit<AutomationNode, "position">;
type Settings = Record<string, unknown>;

/** The six carousel layouts, each shown as its first slide, to pick one. */
export function LayoutPicker({
  value,
  onChange,
}: {
  value: CarouselLayout;
  onChange: (layout: CarouselLayout) => void;
}) {
  return (
    <RadioGroup
      value={value}
      onValueChange={(layout) => onChange(layout as CarouselLayout)}
      aria-label="Layout"
      className="grid grid-cols-3 gap-3"
    >
      {CAROUSEL_LAYOUTS.map((layout) => {
        const picked = layout.id === value;
        return (
          <RadioGroupPrimitive.Item
            key={layout.id}
            value={layout.id}
            title={layout.description}
            className={cn(
              "group flex flex-col gap-1.5 rounded-md p-1 text-left outline-none transition-colors",
              "focus-visible:ring-ring/50 focus-visible:ring-[3px]",
              picked ? "bg-accent" : "hover:bg-accent/60",
            )}
          >
            {/* biome-ignore lint/performance/noImgElement: small fixed pictures from /public */}
            <img
              src={`/carousel-layouts/${layout.id}.webp`}
              alt=""
              width={360}
              height={450}
              className={cn(
                "aspect-[4/5] w-full rounded-sm object-cover",
                picked ? "ring-primary ring-2" : "ring-border ring-1",
              )}
            />
            <span
              className={cn("px-0.5 text-xs", picked ? "font-medium" : "text-muted-foreground")}
            >
              {layout.title}
            </span>
          </RadioGroupPrimitive.Item>
        );
      })}
    </RadioGroup>
  );
}

/** The size of the slides: Instagram's tall 4:5, or square. */
export function SizeSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (size: "4:5" | "1:1") => void;
}) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as "4:5" | "1:1")}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(CAROUSEL_SIZES).map(([size, about]) => (
          <SelectItem key={size} value={size}>
            {about.title}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Carousel From A Video, up top: the look, how many slides, and the last slide. */
export function CarouselMain({
  node,
  onChange,
}: {
  node: NodeContent;
  onChange: (input: Settings) => void;
}) {
  const set = (name: string, value: unknown) => onChange(setOrClear(node.input, name, value));
  const used = carouselNodeSettings(node.input);
  const id = (name: string) => `node-${node.id}-${name}`;
  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Layout</FieldLabel>
        <LayoutPicker value={used.layout} onChange={(layout) => set("layout", layout)} />
        <FieldDescription>
          {CAROUSEL_LAYOUTS.find((one) => one.id === used.layout)?.description} Uses your brand
          colour, font and logo from Settings.
        </FieldDescription>
      </Field>
      <div className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-4">
        <Field>
          <FieldLabel htmlFor={id("count")}>Slides</FieldLabel>
          <NumberBox
            id={id("count")}
            value={node.input.count ?? used.count}
            min={MIN_CAROUSEL_SLIDES}
            max={CAROUSEL_NODE_MAX}
            onSave={(value) => set("count", value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={id("size")}>Size</FieldLabel>
          <SizeSelect id={id("size")} value={used.size} onChange={(size) => set("size", size)} />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor={id("cta")}>Last slide</FieldLabel>
        <Input
          id={id("cta")}
          defaultValue={typeof node.input.cta === "string" ? node.input.cta : used.cta}
          maxLength={200}
          placeholder="No last slide"
          onChange={(event) => onChange({ ...node.input, cta: event.target.value })}
        />
      </Field>
      <div className="grid grid-cols-2 gap-x-6 gap-y-4">
        <Field>
          <FieldLabel htmlFor={id("name")}>Your name</FieldLabel>
          <Input
            id={id("name")}
            defaultValue={used.name}
            maxLength={60}
            placeholder="Ana Ruiz"
            onChange={(event) => set("name", event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={id("handle")}>Handle</FieldLabel>
          <Input
            id={id("handle")}
            defaultValue={used.handle}
            maxLength={60}
            placeholder="@anaruiz"
            onChange={(event) => set("handle", event.target.value)}
          />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor={id("about")}>What it should be about</FieldLabel>
        <Textarea
          id={id("about")}
          defaultValue={used.lookFor}
          placeholder="The strongest points"
          maxLength={1000}
          rows={2}
          onChange={(event) => set("lookFor", event.target.value)}
        />
      </Field>
      <FieldDescription>
        Uses AI once per video to write the slides from what was said. Each slide is checked against
        the transcript word for word; one that is not is left out.
      </FieldDescription>
    </FieldGroup>
  );
}
