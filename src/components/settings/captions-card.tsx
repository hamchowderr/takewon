"use client";

import { api } from "@convex/_generated/api";
import {
  CAPTION_SHAPES,
  DEFAULT_SPOKEN_LANGUAGE,
  DETECT_LANGUAGE,
  SPOKEN_LANGUAGES,
  type CaptionLook,
  type CaptionSetup,
  type CaptionShape,
  type CaptionStyle,
  LOOK_WORDS,
} from "@takewon/automation-core";
import { useMutation } from "convex/react";
import { ArrowRight, Copy, Plus, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import { CaptionStyleGroups } from "@/components/automations/caption-style-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";

import { CAPTION_EXAMPLE_WORDS } from "./caption-example-words";
import { CaptionLivePreview, CaptionPreview } from "./caption-preview";
import { EXAMPLES, ExamplePane, useExample, WithExample } from "./example-pane";
import { SettingRow, SettingsSection, SettingsTabs } from "./settings-shell";
import { useTouch } from "@/hooks/use-narrow";

import { StyleEditor } from "./captions-style-editor";

function same(a: CaptionSetup, b: CaptionSetup) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** A name for a new style that no other style has. */
function freeName(base: string, taken: string[]): string {
  let name = base;
  for (let n = 2; taken.some((other) => other.toLowerCase() === name.toLowerCase()); n += 1) {
    name = `${base} ${n}`;
  }
  return name;
}

/** The example clip a built-in style was rendered to (public/examples/captions). */
const builtInClip = (name: string) =>
  `${EXAMPLES}/captions/${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.mp4`;

/**
 * The example beside the styles: a built-in style plays the clip the toolkit rendered with
 * it; a style of your own, or one being changed, is drawn live over the same clip.
 */
function CaptionExample({
  style,
  look,
  builtIn,
  font,
}: {
  style: CaptionStyle | null;
  /** The look to show, with anything being tried in the editor. */
  look: CaptionLook | null;
  builtIn: CaptionStyle[];
  font?: string;
}) {
  if (!style || !look) return <ExamplePane src={null} label="Pick a style to see it." />;
  const asBuilt = builtIn.find((each) => each.name === style.name);
  // The rendered clip is only true to the style when nothing changes how it looks: a brand
  // font is used by built-in looks, which name none, so that is drawn live too.
  const real = asBuilt && !font && JSON.stringify(asBuilt.look) === JSON.stringify(look);
  const label = `Example: ${style.name}`;
  if (real) return <ExamplePane src={builtInClip(style.name)} label={label} />;
  return (
    <ExamplePane label={label}>
      <CaptionLivePreview
        look={look}
        font={font}
        video={`${EXAMPLES}/captions/plain.mp4`}
        segments={CAPTION_EXAMPLE_WORDS}
      />
    </ExamplePane>
  );
}

/**
 * Captions in Settings: words the transcript gets wrong, saved caption looks, the look
 * each video shape gets, and the language spoken in the team's videos. Every caption and
 * transcribe step uses them without being told.
 */
export function CaptionsCard({
  captions,
  builtIn,
  builtInByShape,
  font,
  canEdit,
}: {
  captions: CaptionSetup;
  builtIn: CaptionStyle[];
  builtInByShape: Record<CaptionShape, string>;
  /** The team's font from Brand, used by a look that names none. */
  font?: string;
  canEdit: boolean;
}) {
  const touch = useTouch();
  const team = useActiveTeam();
  const setCaptions = useMutation(api.team.teamSettings.setCaptions);
  // What this person has changed and not saved yet; null shows what is saved.
  const [draft, setDraft] = useState<CaptionSetup | null>(null);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<string | null>(captions.styles[0]?.name ?? null);
  const shown = draft ?? captions;
  const changed = draft !== null && !same(draft, captions);
  const change = (next: Partial<CaptionSetup>) => setDraft({ ...shown, ...next });
  const all = [...shown.styles, ...builtIn];
  const opened = all.find((style) => style.name === open) ?? null;
  // The style under the pointer plays its example; otherwise the open one does, with
  // whatever the pointer is on in its editor (a word effect, a position) tried on it.
  const { example, hover } = useExample<string>();
  const [trying, setTrying] = useState<Partial<CaptionLook> | null>(null);
  const pointed = example ? (all.find((style) => style.name === example) ?? null) : null;
  // With nothing pointed at or open, the first built-in one plays: a phone has no pointer,
  // so the example would otherwise stand empty above the styles.
  const exampleStyle = pointed ?? opened ?? builtIn[0] ?? null;
  const exampleLook = pointed
    ? pointed.look
    : opened
      ? { ...opened.look, ...trying }
      : (builtIn[0]?.look ?? null);
  const ownIndex = shown.styles.findIndex((style) => style.name === open);
  const shapeStyle = (shape: CaptionShape) => {
    const picked = shown.byShape[shape];
    return picked && all.some((style) => style.name === picked) ? picked : builtInByShape[shape];
  };

  function setFix(index: number, part: "find" | "replace", value: string) {
    change({
      fixes: shown.fixes.map((fix, at) => (at === index ? { ...fix, [part]: value } : fix)),
    });
  }

  function addStyle(from: CaptionStyle) {
    const name = freeName(
      from.name === "Bold highlight" ? "Our captions" : `${from.name} copy`,
      all.map((style) => style.name),
    );
    change({ styles: [...shown.styles, { name, look: { ...from.look } }] });
    setOpen(name);
  }

  function updateStyle(next: CaptionStyle) {
    const before = shown.styles[ownIndex];
    const renamed = before.name !== next.name;
    change({
      styles: shown.styles.map((style, at) => (at === ownIndex ? next : style)),
      // A renamed style keeps its place on every shape it was picked for.
      byShape: renamed
        ? Object.fromEntries(
            Object.entries(shown.byShape).map(([shape, name]) => [
              shape,
              name === before.name ? next.name : name,
            ]),
          )
        : shown.byShape,
    });
    if (renamed) setOpen(next.name);
  }

  function removeStyle() {
    const name = shown.styles[ownIndex].name;
    change({
      styles: shown.styles.filter((_, at) => at !== ownIndex),
      byShape: Object.fromEntries(
        Object.entries(shown.byShape).filter(([, picked]) => picked !== name),
      ),
    });
    setOpen(null);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    try {
      await setCaptions({ organizationId: team.id, captions: draft });
      setDraft(null);
      toast.success("Captions saved.");
    } catch (caught) {
      toast.error(errorMessage(caught, "Captions could not be saved. Try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-10">
      <SettingsTabs
        label="Captions"
        tabs={[
          { id: "styles", label: "Styles" },
          { id: "shapes", label: "Style For Each Shape" },
          { id: "words", label: "Word Fixes" },
          { id: "language", label: "Spoken Language" },
        ]}
      >
        <TabsContent value="styles">
          <WithExample
            example={
              <CaptionExample
                style={exampleStyle}
                look={exampleLook}
                builtIn={builtIn}
                font={font}
              />
            }
          >
            <SettingsSection
              description={
                touch
                  ? "Tap one to see it play and pick it. Copy a built-in one to make your own."
                  : "Point at one to see it play, or pick one to change it. Copy a built-in one to make your own."
              }
              aria-label="Styles"
            >
              <div className="flex flex-wrap gap-1">
                {all.map((style) => {
                  const own = shown.styles.includes(style);
                  const active = style.name === open;
                  return (
                    <button
                      key={`${own ? "own" : "built"}:${style.name}`}
                      type="button"
                      aria-pressed={active}
                      aria-label={`${style.name}${own ? "" : ", built in"}`}
                      onClick={() => setOpen(active ? null : style.name)}
                      {...hover(style.name)}
                      className={cn(
                        "choice-tile focus-visible:ring-ring/50 flex w-[5.25rem] flex-col gap-1.5 rounded-xl p-1.5 text-left focus-visible:ring-3",
                      )}
                    >
                      <CaptionPreview look={style.look} font={font} zoom={0.65} />
                      <span className="truncate px-0.5 text-xs font-medium">{style.name}</span>
                    </button>
                  );
                })}
              </div>

              {opened &&
                (ownIndex >= 0 ? (
                  <StyleEditor
                    key={ownIndex}
                    style={opened}
                    font={font}
                    taken={all.map((style) => style.name).filter((name) => name !== opened.name)}
                    canEdit={canEdit}
                    onChange={updateStyle}
                    onRemove={removeStyle}
                    onTry={setTrying}
                  />
                ) : (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <p className="text-muted-foreground text-sm text-pretty">
                      {opened.name}: {LOOK_WORDS[opened.look.style ?? "classic"].text.toLowerCase()}
                      . Built in, so it stays as it is.
                    </p>
                    {canEdit && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => addStyle(opened)}
                      >
                        <Copy />
                        Make a copy to change
                      </Button>
                    )}
                  </div>
                ))}
            </SettingsSection>
          </WithExample>
        </TabsContent>
        <TabsContent value="shapes">
          <SettingsSection
            description="Your team's caption look, the same one your brand kit and Style Setup set. A client's brand kit can pick its own."
            aria-label="Style for Each Shape"
          >
            <div className="flex flex-col gap-4">
              {CAPTION_SHAPES.map(({ shape, label, example }) => (
                <SettingRow
                  key={shape}
                  label={label}
                  htmlFor={`caption-shape-${shape}`}
                  description={example}
                >
                  <Select
                    value={shapeStyle(shape)}
                    disabled={!canEdit}
                    onValueChange={(name) =>
                      change({ byShape: { ...shown.byShape, [shape]: name } })
                    }
                  >
                    <SelectTrigger id={`caption-shape-${shape}`} className="w-48">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <CaptionStyleGroups yours={shown.styles} builtIn={builtIn} />
                    </SelectContent>
                  </Select>
                </SettingRow>
              ))}
            </div>
          </SettingsSection>
        </TabsContent>
        <TabsContent value="words">
          <SettingsSection
            description="Words the transcript gets wrong, and how to write them. One word each."
            aria-label="Word Fixes"
          >
            {shown.fixes.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {shown.fixes.map((fix, index) => (
                  <li
                    key={index}
                    className="grid grid-cols-[1fr_1rem_1fr_2.25rem] items-center gap-2"
                  >
                    <Input
                      aria-label={`Word ${index + 1} heard as`}
                      value={fix.find}
                      placeholder="Heard as"
                      maxLength={60}
                      disabled={!canEdit}
                      autoComplete="off"
                      onChange={(event) => setFix(index, "find", event.target.value)}
                    />
                    <ArrowRight className="text-muted-foreground size-4" aria-hidden="true" />
                    <Input
                      aria-label={`Word ${index + 1} written as`}
                      value={fix.replace}
                      placeholder="Written as"
                      maxLength={60}
                      disabled={!canEdit}
                      autoComplete="off"
                      onChange={(event) => setFix(index, "replace", event.target.value)}
                    />
                    {canEdit && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground"
                        title="Remove"
                        onClick={() =>
                          change({ fixes: shown.fixes.filter((_, at) => at !== index) })
                        }
                      >
                        <X />
                        <span className="sr-only">Remove word {index + 1}</span>
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-sm">No word fixes yet.</p>
            )}
            {canEdit && (
              <div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground -ml-2"
                  onClick={() => change({ fixes: [...shown.fixes, { find: "", replace: "" }] })}
                >
                  <Plus />
                  Add a word
                </Button>
              </div>
            )}
          </SettingsSection>
        </TabsContent>
        <TabsContent value="language">
          <SettingsSection
            description="Transcripts and captions listen for this language. A step can still set its own."
            aria-label="Spoken Language"
          >
            <SettingRow
              label="Language spoken in your videos"
              htmlFor="spoken-language"
              description="Detecting it guesses from the first 30 seconds, so a video that opens on music can be heard as the wrong language."
            >
              <Select
                value={shown.language ?? DEFAULT_SPOKEN_LANGUAGE}
                disabled={!canEdit}
                onValueChange={(language) => change({ language })}
              >
                <SelectTrigger id="spoken-language" className="w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={DETECT_LANGUAGE}>Detect in each video</SelectItem>
                  <SelectSeparator />
                  {SPOKEN_LANGUAGES.map((language) => (
                    <SelectItem key={language.code} value={language.code}>
                      {language.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingRow>
          </SettingsSection>
        </TabsContent>
      </SettingsTabs>

      {canEdit ? (
        <div className="flex items-center gap-2">
          <Button type="submit" disabled={saving || !changed}>
            {saving ? "Saving" : "Save"}
          </Button>
          {changed && (
            <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
              Undo changes
            </Button>
          )}
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">
          Only a team owner or admin can change these.
        </p>
      )}
    </form>
  );
}
