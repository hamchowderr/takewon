"use client";

import { api } from "@convex/_generated/api";
import {
  proposalFromAnswers,
  proposalFromFindings,
  proposalFromKit,
  readGuide,
  type StyleAnswers,
  type StyleProposal,
  teamChangesOf,
} from "@takewon/automation-core";
import { useAction, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import { useTeamSettings } from "@/components/settings/settings-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import { StyleBoard } from "./style-board";
import { FromExamples } from "./style-examples";
import { StyleQuestions } from "./style-questions";

type Start = "website" | "guide" | "videos" | "questions";

/** Whether a read found the brand's own colours or fonts, or only gave back the defaults. */
function foundAnything(proposal: StyleProposal): boolean {
  return proposal.sources.colors !== "default" || proposal.sources.fonts !== "default";
}

function FromWebsite({ onRead }: { onRead: (proposal: StyleProposal, logos: string[]) => void }) {
  const team = useActiveTeam();
  const readWebsite = useAction(api.style.styleSetup.readWebsite);
  const [url, setUrl] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    try {
      const read = await readWebsite({ organizationId: team.id, url });
      onRead(read.proposal, read.logoCandidates);
    } catch (error) {
      toast.error(
        errorMessage(error, "Couldn't read that website. Paste your brand guide instead."),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2" aria-label="Read my website">
      <label htmlFor="style-site" className="text-base font-medium">
        Your website
      </label>
      <p className="text-muted-foreground max-w-prose text-sm">
        takewon reads the logo, colours, fonts and social accounts from the page. Nothing is saved
        until you say so.
      </p>
      <div className="flex max-w-xl flex-wrap gap-2">
        <Input
          id="style-site"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="yourbrand.com"
          inputMode="url"
          autoComplete="url"
          className="min-w-0 flex-1"
        />
        <Button type="submit" disabled={pending || !url.trim()}>
          {pending ? "Reading…" : "Read my website"}
        </Button>
      </div>
    </form>
  );
}

function FromGuide({ onRead }: { onRead: (proposal: StyleProposal, logos: string[]) => void }) {
  const [text, setText] = useState("");

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const findings = readGuide(text);
    onRead(proposalFromFindings(findings, "guide"), findings.logoCandidates);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2" aria-label="Read my guide">
      <label htmlFor="style-guide" className="text-base font-medium">
        Your brand guide
      </label>
      <p className="text-muted-foreground max-w-prose text-sm">
        Paste a DESIGN.md, or the text of your brand guide. takewon picks out its colours, fonts and
        links.
      </p>
      <Textarea
        id="style-guide"
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={8}
        className="max-w-2xl font-mono text-sm"
      />
      <div>
        <Button type="submit" disabled={!text.trim()}>
          Read my guide
        </Button>
      </div>
    </form>
  );
}

/**
 * The style setup: start from a website, a pasted guide, example videos or four questions, then look at
 * the style board and save it as the team's brand. It falls through to the questions when
 * a website or guide gives nothing to go on.
 */
export function StyleSetupView() {
  const team = useActiveTeam();
  const settings = useTeamSettings();
  const apply = useMutation(api.style.styleSetup.apply);
  const [start, setStart] = useState<Start>("website");
  const [proposal, setProposal] = useState<StyleProposal | null>(null);
  const [logos, setLogos] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  // What a website or guide gave when it had no colours or fonts, kept under the answers.
  const [read, setBase] = useState<StyleProposal | undefined>(undefined);
  // Otherwise the answers start from what the team's brand kit already holds.
  const kit = useQuery(api.style.brandKits.get, { organizationId: team.id });
  const base =
    read ??
    (kit
      ? proposalFromKit({
          name: kit.name,
          logo: kit.own.logos?.full,
          colors: kit.own.colors,
          fonts: kit.own.fonts,
        })
      : undefined);

  function onRead(read: StyleProposal, candidates: string[]) {
    setLogos(candidates);
    setSaved(false);
    if (foundAnything(read)) {
      setNotice(null);
      setProposal(read);
      return;
    }
    // Nothing of the brand's own came back: keep what was found (a name, a logo) and ask.
    setNotice(
      "No colours or fonts turned up there. Answer four questions and we'll start from those.",
    );
    setProposal(null);
    setStart("questions");
    setBase(read);
  }

  function onExamples(read: StyleProposal) {
    setLogos([]);
    setSaved(false);
    setNotice(null);
    setProposal(read);
  }

  function onNoExamples() {
    setNotice(
      "None of those videos could be read. Answer four questions and we'll start from those.",
    );
    setStart("questions");
  }

  function onAnswers(answers: StyleAnswers) {
    setSaved(false);
    setNotice(null);
    setProposal(proposalFromAnswers(answers, base));
  }

  async function onSave() {
    if (!proposal) return;
    setSaving(true);
    try {
      const changes = teamChangesOf(proposal);
      await apply({
        organizationId: team.id,
        brand: changes.brand,
        captionStyle: changes.captionStyle,
        motion: changes.motion,
      });
      setSaved(true);
      toast.success("Saved. Every automation uses this style from now on.");
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't save the style. Try again."));
    } finally {
      setSaving(false);
    }
  }

  const canEdit = settings?.canEdit ?? false;

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Style Setup</h1>
        <p className="text-muted-foreground max-w-prose text-sm">
          Set your look once: logo, colours, fonts, captions and motion graphics. Start from your
          website, brand guide or example videos, or answer four questions, then check it on your
          own video.
        </p>
      </div>
      {settings && !canEdit ? (
        <p className="text-muted-foreground max-w-prose rounded-xl bg-surface px-4 py-3 text-sm">
          Only the team&apos;s owners and admins can change its style.
        </p>
      ) : proposal ? (
        <div className="flex flex-col gap-4">
          <StyleBoard
            proposal={proposal}
            logoCandidates={logos}
            onChange={(next) => {
              setProposal(next);
              setSaved(false);
            }}
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={onSave} disabled={saving}>
              {saving ? "Saving…" : saved ? "Saved" : "Use this style"}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setProposal(null);
                setSaved(false);
              }}
            >
              Start again
            </Button>
            {saved && (
              <Link href="/brand/team" className="text-sm underline underline-offset-4">
                See it in your brand kit
              </Link>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <Segmented
            aria-label="Start from"
            value={start}
            onValueChange={(next) => {
              setStart(next);
              setNotice(null);
            }}
            options={[
              { value: "website", label: "Website" },
              { value: "guide", label: "Brand guide" },
              { value: "videos", label: "Example videos" },
              { value: "questions", label: "Four questions" },
            ]}
            // Four choices do not fit one line on a phone: two rows of two there.
            className="grid h-auto w-full max-w-xl grid-cols-2 *:min-h-8 pointer-coarse:h-auto pointer-coarse:*:min-h-11 sm:flex sm:h-9 sm:pointer-coarse:h-12 sm:*:min-h-0"
          />
          {notice && (
            <p role="status" className="max-w-prose rounded-xl bg-surface px-4 py-3 text-sm">
              {notice}
            </p>
          )}
          {start === "website" && <FromWebsite onRead={onRead} />}
          {start === "guide" && <FromGuide onRead={onRead} />}
          {start === "videos" && <FromExamples onRead={onExamples} onNothing={onNoExamples} />}
          {start === "questions" && (
            <StyleQuestions
              key={base ? "saved" : "new"}
              initial={base ? { color: base.colors.primary.toUpperCase() } : undefined}
              onDone={onAnswers}
            />
          )}
        </div>
      )}
    </>
  );
}
