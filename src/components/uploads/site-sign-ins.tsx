"use client";

import { api } from "@convex/_generated/api";
import { readCookies, siteOfHost } from "@convex/lib/cookiesTxt";
import { useAction, useQuery } from "convex/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ChangeEvent, type FormEvent, type ReactNode, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

const EXTENSION =
  "https://chromewebstore.google.com/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc";

/** What the window is called, and the words a failed link uses to send people to it. */
export const SITE_SIGN_INS = "Site Sign-Ins";

/*
 * # Site Sign-Ins
 *
 * Pasting a link brings a video in from most sites as they are; YouTube, Vimeo, Reddit and
 * private posts answer a server only when it is signed in. The cookies of a browser signed
 * in to them get past that. They live with Paste a link, where they are needed, not in
 * Settings: they connect no app. Kept per site and encrypted, and shown afterwards by site
 * only; a paste adds or updates the sites in it and leaves the others alone. Whatever is
 * pasted is mended into a clean cookies.txt (lib/cookiesTxt.ts), so nobody fixes it by hand.
 */

/** The Site Sign-Ins window; `forSite` is the site of the failed link it was opened from. */
function SiteSignInsDialog({
  open,
  onOpenChange,
  forSite,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  forSite?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle>{SITE_SIGN_INS}</DialogTitle>
          <DialogDescription>
            Some sites share a video only with someone signed in. Your browser&apos;s cookies sign
            in for you.
          </DialogDescription>
        </DialogHeader>
        <SiteSignIns forSite={forSite} />
      </DialogContent>
    </Dialog>
  );
}

export function SiteSignIns({ forSite }: { forSite?: string }) {
  const team = useActiveTeam();
  const settings = useQuery(api.team.teamSettings.get, { organizationId: team.id });
  if (!settings) {
    return (
      <div className="px-6 pb-6">
        <Skeleton className="h-40 rounded-xl" />
      </div>
    );
  }
  return <CookiesForm sites={settings.siteSignIns} canEdit={settings.canEdit} forSite={forSite} />;
}

/** A quiet button that opens Site Sign-Ins, for the line under Paste a link and failed links. */
export function SiteSignInsButton({
  children = SITE_SIGN_INS,
  forSite,
}: {
  children?: ReactNode;
  forSite?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="cursor-pointer underline underline-offset-2"
      >
        {children}
      </button>
      <SiteSignInsDialog open={open} onOpenChange={setOpen} forSite={forSite} />
    </>
  );
}

/**
 * Site Sign-Ins opened from an address (SITE_SIGN_INS_HREF), such as the old Settings page
 * or a link the agent gives. Closing it takes the address back to the plain Library.
 */
export function SiteSignInsFromAddress() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const open = params.get("open") === "site-sign-ins";
  return (
    <SiteSignInsDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) router.replace(pathname, { scroll: false });
      }}
    />
  );
}

const day = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

const listed = (sites: string[]) =>
  sites.length < 2 ? sites.join("") : `${sites.slice(0, -1).join(", ")} and ${sites.at(-1)}`;

/** Cookies copied as one "name=value; ..." line, which do not say their site. */
const isHeaderLine = (text: string) => {
  const trimmed = text.trim();
  return trimmed.includes("=") && !/[\t\n]/.test(trimmed) && !/^[[{]/.test(trimmed);
};

function CookiesForm({
  sites,
  canEdit,
  forSite,
}: {
  sites: { site: string; setAt: number }[];
  canEdit: boolean;
  forSite?: string;
}) {
  const team = useActiveTeam();
  const save = useAction(api.integrations.videoCookies.set);
  const remove = useAction(api.integrations.videoCookies.remove);
  const [text, setText] = useState("");
  const [site, setSite] = useState(forSite ? siteOfHost(forSite) : "");
  const [busy, setBusy] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  // Read and mended as it is pasted, the same way the server does it.
  const check = useMemo(
    () => (text.trim() ? readCookies(text, { site: site.trim() || undefined }) : null),
    [text, site],
  );
  const asksForSite = isHeaderLine(text);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check?.ok) return;
    setBusy("save");
    try {
      const saved = await save({
        organizationId: team.id,
        text,
        ...(asksForSite ? { site: site.trim() } : {}),
      });
      setText("");
      toast.success(
        `Saved for ${listed(saved.sites)}. Links from ${saved.sites.length > 1 ? "them" : "it"} now go in signed in.`,
      );
      if (saved.runOut.length > 0) {
        toast.warning(
          `The cookies for ${listed(saved.runOut)} had run out, so they were left out. Sign in there again and copy them again.`,
        );
      }
    } catch (caught) {
      toast.error(errorMessage(caught, "The cookies could not be saved. Try again."));
    } finally {
      setBusy(null);
    }
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (chosen) setText(await chosen.text());
  }

  async function onRemove(one: string) {
    setBusy(one);
    try {
      await remove({ organizationId: team.id, site: one });
      toast.success(`The cookies for ${one} are removed.`);
    } catch (caught) {
      toast.error(errorMessage(caught, "The cookies could not be removed. Try again."));
    } finally {
      setBusy(null);
    }
  }

  const body = (
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 pb-6 text-sm">
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="bg-muted/50 flex flex-col gap-1 rounded-lg px-4 py-3">
          <dt className="font-medium">Works as it is</dt>
          <dd className="text-muted-foreground">
            TikTok, public Instagram reels, Facebook, X, LinkedIn, Dailymotion and links to video
            files.
          </dd>
        </div>
        <div className="bg-muted/50 flex flex-col gap-1 rounded-lg px-4 py-3">
          <dt className="font-medium">Needs your cookies</dt>
          <dd className="text-muted-foreground">
            YouTube, Vimeo, Reddit and private posts. They ask a server to sign in first.
          </dd>
        </div>
      </dl>

      {sites.length > 0 && (
        <section aria-label="Signed in" className="flex flex-col gap-1">
          <h3 className="font-medium">Signed in</h3>
          <ul aria-label="Sites with cookies" className="flex flex-col">
            {sites.map((entry) => (
              <li key={entry.site} className="flex items-center justify-between gap-3 py-1">
                <span className="min-w-0">
                  <span className="font-medium">{entry.site}</span>
                  <span className="text-muted-foreground">{` · added ${day(entry.setAt)}`}</span>
                </span>
                {canEdit && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove the cookies for ${entry.site}`}
                    disabled={busy !== null}
                    onClick={() => void onRemove(entry.site)}
                  >
                    {busy === entry.site ? "Removing" : "Remove"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {canEdit ? (
        <section aria-label="Add a site" className="flex flex-col gap-3">
          <h3 className="font-medium">
            {sites.length > 0 ? "Add or update a site" : "Add a site"}
          </h3>
          <ol className="text-muted-foreground flex list-decimal flex-col gap-1 pl-5">
            <li>Sign in to the site in Chrome.</li>
            <li>
              Click{" "}
              <a
                href={EXTENSION}
                target="_blank"
                rel="noreferrer"
                className="text-foreground underline underline-offset-2"
              >
                Get cookies.txt LOCALLY
              </a>
              , then Copy.
            </li>
            <li>Paste here and save. Other sites stay as they are.</li>
          </ol>
          <label htmlFor="video-cookies" className="sr-only">
            Cookies
          </label>
          <Textarea
            id="video-cookies"
            placeholder="Paste the cookies here"
            spellCheck={false}
            autoComplete="off"
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-describedby="video-cookies-check"
            // Fixed size, lines wrapped: a pasted file's long lines must not widen the dialog.
            className="field-sizing-fixed h-28 min-w-0 font-mono text-xs break-all"
          />
          {asksForSite && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="cookies-site" className="font-medium">
                Which site are these for?
              </label>
              <Input
                id="cookies-site"
                placeholder="youtube.com"
                value={site}
                onChange={(event) => setSite(event.target.value)}
                className="max-w-xs"
              />
            </div>
          )}
          {check !== null && (
            <p id="video-cookies-check" aria-live="polite" className="text-muted-foreground">
              {check.ok
                ? `Ready for ${listed(Object.keys(check.bySite))}.${
                    check.runOut.length > 0
                      ? ` The cookies for ${listed(check.runOut)} have run out and will be left out.`
                      : ""
                  }`
                : check.needsSite
                  ? "Type the site these cookies are for."
                  : check.problem}
            </p>
          )}
          <p className="text-muted-foreground text-xs">
            Use an account made for this rather than your own: a site may sign it out when a server
            uses it. Kept encrypted; only the site names are ever shown.
          </p>
          <input
            ref={file}
            type="file"
            accept=".txt,.json,text/plain,application/json"
            className="sr-only"
            aria-label="Choose a cookies file"
            onChange={onFile}
          />
        </section>
      ) : (
        sites.length === 0 && (
          <p className="text-muted-foreground">
            No cookies yet. Only a team owner or admin can add them.
          </p>
        )
      )}
    </div>
  );

  if (!canEdit) return body;
  return (
    <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
      {body}
      <div className="bg-muted/40 flex flex-wrap items-center justify-end gap-2 px-6 py-4">
        <Button type="button" variant="ghost" onClick={() => file.current?.click()}>
          Choose a file
        </Button>
        <Button type="submit" disabled={busy !== null || !check?.ok}>
          {busy === "save" ? "Saving" : "Save cookies"}
        </Button>
      </div>
    </form>
  );
}
