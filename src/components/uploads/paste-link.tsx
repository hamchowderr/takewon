"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { CircleAlert, Link2 } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { cn } from "@/lib/utils";

import { siteForLink } from "@convex/lib/cookiesTxt";

import { SITE_SIGN_INS, SiteSignInsButton } from "./site-sign-ins";

/**
 * # A video from a link
 *
 * Paste a link to a post on TikTok, Instagram, YouTube, X, Facebook, LinkedIn or another
 * video site, and the toolkit brings the video into the Library. Used on the Library, and
 * in the Match A Saved Look step to copy the look of a video the team never had a file of.
 */

type LinkShown = NonNullable<ReturnType<typeof useLinks>>[number];

export function useLinks() {
  const team = useActiveTeam();
  return useQuery(api.library.links.recent, { organizationId: team.id });
}

export function PasteLink({
  forLook = false,
  disabled = false,
  className,
  onBrought,
}: {
  /** Called once the link is on its way, so a dialog holding the field can close. */
  onBrought?: () => void;
  /** Study its look once it is in. */
  forLook?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const team = useActiveTeam();
  const bringIn = useMutation(api.library.links.bringIn);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useId();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!url.trim()) return;
    setBusy(true);
    try {
      await bringIn({ organizationId: team.id, url, forLook });
      setUrl("");
      if (!forLook) {
        toast.success("On its way. It shows in the Library once it is in.", {
          description: "Follow it on Jobs, where it says why if it can't be brought in.",
        });
      }
      onBrought?.();
    } catch (caught) {
      toast.error(errorMessage(caught, "The link could not be brought in. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className={cn("flex w-full flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium">
        {forLook ? "Or paste a link to a video" : "Paste a link to a video"}
      </label>
      <div className="flex gap-2">
        <Input
          id={id}
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          className="min-w-0 flex-1"
          disabled={disabled}
        />
        <Button
          type="submit"
          variant="secondary"
          disabled={disabled || busy || !url.trim()}
          aria-label={forLook ? "Copy the look of the video at this link" : undefined}
        >
          <Link2 />
          {busy ? "Starting" : forLook ? "Copy its look" : "Bring in"}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs text-pretty">
        TikTok, Instagram, YouTube, X, Facebook, LinkedIn and most other video sites. Sites that
        want a sign-in need your cookies in <SiteSignInsButton />.
      </p>
    </form>
  );
}

/** One link on its way in, or one that could not be brought in, with a way to put it away. */
export function LinkRow({ link }: { link: LinkShown }) {
  const team = useActiveTeam();
  const dismiss = useMutation(api.library.links.dismiss);
  const bringIn = useMutation(api.library.links.bringIn);
  const [busy, setBusy] = useState(false);
  const putAway = () =>
    dismiss({ organizationId: team.id, importId: link._id as Id<"linkImports"> });
  // Brings the same link in again; the new try takes this row's place.
  async function tryAgain() {
    setBusy(true);
    try {
      await bringIn({ organizationId: team.id, url: link.url });
    } catch (caught) {
      toast.error(errorMessage(caught, "The link could not be brought in. Try again."));
    } finally {
      setBusy(false);
    }
  }

  if (link.status === "importing" || (link.forLook === "waiting" && !link.error)) {
    return (
      <div className="flex items-start gap-2 text-sm" data-link="coming">
        <Spinner className="mt-0.5 shrink-0" />
        <span className="min-w-0 text-pretty">
          {link.status === "importing"
            ? `Bringing in the video from ${link.site}.`
            : `The video from ${link.site} is in. Reading its size and length.`}
          {link.forLook ? " Its look is studied as soon as it is in." : ""}
        </span>
      </div>
    );
  }
  return (
    <div
      className="bg-muted/50 flex flex-wrap items-start gap-x-3 gap-y-1 rounded-lg px-3 py-2.5"
      data-link="failed"
    >
      <CircleAlert className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="flex min-w-48 flex-1 flex-col gap-0.5 text-sm">
        <p className="font-medium">Could not bring in the video from {link.site}</p>
        <p className="text-muted-foreground text-pretty">
          <WithSettingsLink text={link.error ?? ""} site={siteForLink(link.url) ?? undefined} />
        </p>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {!link.forLook && (
          <Button variant="ghost" size="sm" onClick={() => void tryAgain()} disabled={busy}>
            {busy ? "Starting" : "Try again"}
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={putAway}>
          {link.forLook ? "Try another link" : "Put away"}
        </Button>
      </div>
    </div>
  );
}

/** Where failed links used to send people, still found in messages saved before the move. */
const OLD_PLACE = "Settings, Video Links";

/** A message that sends the reader to Site Sign-Ins opens it right there, one click away. */
export function WithSettingsLink({ text, site }: { text: string; site?: string }) {
  const name = text.includes(SITE_SIGN_INS) ? SITE_SIGN_INS : OLD_PLACE;
  const at = text.indexOf(name);
  if (at === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <SiteSignInsButton forSite={site} />
      {text.slice(at + name.length)}
    </>
  );
}
