"use client";

import type {
  AutomationNode,
  CaptionSetup,
  CaptionShape,
  CaptionStyle,
} from "@takewon/automation-core";
import { CAPTION_SHAPES, CAPTION_STYLE_SETTING } from "@takewon/automation-core";

import Link from "next/link";

import { Button } from "@/components/ui/button";

import { Field, FieldLabel } from "@/components/ui/field";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { isBlank } from "./step-handled";

type NodeContent = Omit<AutomationNode, "position">;

export type TeamCaptions = {
  setup: CaptionSetup;
  builtIn: CaptionStyle[];
  builtInByShape: Record<CaptionShape, string>;
  /** Whose brand kit picked the look, when it is not the team's own. */
  from?: { kind: "team" } | { kind: "person" } | { kind: "client"; name: string; clientId: string };
};

/** Where the look a caption step uses is set, as a link. */
function LookSource({ from }: { from: TeamCaptions["from"] }) {
  if (from?.kind === "client") {
    return (
      <Link href={`/brand/clients/${from.clientId}`} className="underline underline-offset-2">
        {from.name}&apos;s brand kit
      </Link>
    );
  }
  if (from?.kind === "person") {
    return (
      <Link href="/brand/me" className="underline underline-offset-2">
        your brand kit
      </Link>
    );
  }
  return (
    <Link href="/brand/team" className="underline underline-offset-2">
      your team&apos;s caption look
    </Link>
  );
}

const MATCH_SHAPE = "__shape__";

/** The look each shape of video gets from a caption setup, by name, as a run picks it. */
export function shapeLooks({ setup, builtIn, builtInByShape }: TeamCaptions) {
  const all = [...setup.styles, ...builtIn];
  return CAPTION_SHAPES.map(({ shape, label }) => {
    const picked = setup.byShape[shape];
    const style =
      (picked && all.find((one) => one.name === picked)) ||
      all.find((one) => one.name === builtInByShape[shape]);
    return {
      shape,
      label: label.replace(" videos", ""),
      name: style?.name ?? builtInByShape[shape],
      look: style?.look ?? null,
    };
  });
}

function without(input: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([name]) => name !== key));
}

/** The team's own caption styles, then the built-in ones, as groups of a select. */
export function CaptionStyleGroups({
  yours,
  builtIn,
}: {
  yours: { name: string }[];
  builtIn: { name: string }[];
}) {
  return (
    <>
      {yours.length > 0 && (
        <SelectGroup>
          <SelectLabel>Yours</SelectLabel>
          {yours.map((style) => (
            <SelectItem key={style.name} value={style.name}>
              {style.name}
            </SelectItem>
          ))}
        </SelectGroup>
      )}
      <SelectGroup>
        <SelectLabel>Built in</SelectLabel>
        {builtIn.map((style) => (
          <SelectItem key={style.name} value={style.name}>
            {style.name}
          </SelectItem>
        ))}
      </SelectGroup>
    </>
  );
}

/** Which of the team's caption styles a caption step uses. */
export function CaptionStylePicker({
  node,
  captions,
  onChange,
}: {
  node: NodeContent;
  captions: TeamCaptions;
  onChange: (input: Record<string, unknown>) => void;
}) {
  const { setup, builtIn } = captions;
  const all = [...setup.styles, ...builtIn];
  const pickedName = node.input[CAPTION_STYLE_SETTING];
  const picked =
    typeof pickedName === "string"
      ? all.find((style) => style.name.toLowerCase() === pickedName.toLowerCase())
      : undefined;
  const own = node.input.settings;
  const hasOwnLook =
    typeof own === "object" && own !== null && Object.values(own).some((value) => !isBlank(value));
  const id = `node-${node.id}-caption-style`;

  return (
    <Field>
      <FieldLabel htmlFor={id}>Caption style</FieldLabel>
      <Select
        value={picked?.name ?? MATCH_SHAPE}
        onValueChange={(value) => {
          const rest = without(node.input, CAPTION_STYLE_SETTING);
          onChange(value === MATCH_SHAPE ? rest : { ...rest, [CAPTION_STYLE_SETTING]: value });
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={MATCH_SHAPE}>Match the video&apos;s shape</SelectItem>
          <CaptionStyleGroups yours={setup.styles} builtIn={builtIn} />
        </SelectContent>
      </Select>
      {hasOwnLook && !picked ? (
        <div className="text-muted-foreground flex flex-col items-start gap-1.5 text-xs text-pretty">
          <p>
            This step has its own look under More options, so your team&apos;s caption styles are
            not used.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onChange(without(node.input, "settings"));
            }}
          >
            Use the team&apos;s styles
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground text-xs text-pretty">
          {picked ? (
            "Used on every video, whatever its shape."
          ) : (
            <>
              {shapeLooks(captions)
                .map(({ label, name }) => `${label}: ${name}`)
                .join(" · ")}
              . From <LookSource from={captions.from} />.
            </>
          )}
        </p>
      )}
    </Field>
  );
}
