"use client";

import { api } from "@convex/_generated/api";
import { readCookies } from "@convex/lib/cookiesTxt";
import { useAction, useQuery } from "convex/react";
import { KeyRound } from "lucide-react";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

const EXTENSION =
  "https://chromewebstore.google.com/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc";

/** What the window is called, and the words a failed link uses to send people to it. */
export const SITE_SIGN_INS = "Site Sign-Ins";

/**
 * # Site Sign-Ins
 *
 * Pasting a link brings a video in from most sites as they are; YouTube, Vimeo, Reddit and
 * private posts answer a server only when it is signed in. The cookies of a browser signed
 * in to them get past that. They live with Paste a link, where they are needed, not in
 * Settings: they connect no app. Kept per site and encrypted, and shown afterwards by site
 * only; a paste adds or updates the sites in it and leaves the others alone.
 */
export function SiteSignIns() {
  const team = useActiveTeam();
  const settings = useQuery(api.teamSettings.get, { organizationId: team.id });
  if (!settings) return <Skeleton className="h-40 rounded-xl" />;
  return <CookiesForm sites={settings.siteSignIns} canEdit={settings.canEdit} />;
}

/** The Site Sign-Ins window. */
export function SiteSignInsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{SITE_SIGN_INS}</DialogTitle>
          <DialogDescription>
            Some sites share a video only with someone signed in. Your browser&apos;s cookies sign
            the toolkit in for you.
          </DialogDescription>
        </DialogHeader>
        <SiteSignIns />
      </DialogContent>
    </Dialog>
  );
}

/** A quiet button that opens Site Sign-Ins, for the line under Paste a link and failed links. */
export function SiteSignInsButton({ children = SITE_SIGN_INS }: { children?: ReactNode }) {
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
      <SiteSignInsDialog open={open} onOpenChange={setOpen} />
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

function CookiesForm({
  sites,
  canEdit,
}: {
  sites: { site: string; setAt: number }[];
  canEdit: boolean;
}) {
  const team = useActiveTeam();
  const save = useAction(api.videoCookies.set);
  const remove = useAction(api.videoCookies.remove);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  // Checked as it is pasted, the same way the server checks it.
  const check = useMemo(() => (text.trim() ? readCookies(text) : null), [text]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check?.ok) return;
    setBusy("save");
    try {
      const saved = await save({ organizationId: team.id, text });
      setText("");
      toast.success(
        `Saved for ${listed(saved.sites)}. Links from ${saved.sites.length > 1 ? "them" : "it"} now go in signed in.`,
      );
      if (saved.runOut.length > 0) {
        toast.warning(
          `The cookies for ${listed(saved.runOut)} had already run out, so they were left out. Sign in there again and export new ones.`,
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

  async function onRemove(site: string) {
    setBusy(site);
    try {
      await remove({ organizationId: team.id, site });
      toast.success(`The cookies for ${site} are removed.`);
    } catch (caught) {
      toast.error(errorMessage(caught, "The cookies could not be removed. Try again."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-6 text-sm">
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

      <section aria-label="Your cookies" className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <KeyRound className="text-muted-foreground size-4" aria-hidden="true" />
          <h3 className="font-medium">Your cookies</h3>
        </div>
        <p className="text-muted-foreground text-pretty">
          <>
            Sign in to the sites in your browser, then export their cookies as a cookies.txt file,
            for example with{" "}
            <a
              href={EXTENSION}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2"
            >
              Get cookies.txt LOCALLY
            </a>
            . Export one site at a time; each is kept apart and goes only with links from that site.
            Use an account made for this rather than your own: a site may sign it out when a server
            uses it. Cookies run out after a while; export them again when links stop working.
          </>
        </p>
        {sites.length > 0 && (
          <ul aria-label="Sites with cookies" className="flex flex-col">
            {sites.map((entry) => (
              <li
                key={entry.site}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"
              >
                <div className="flex min-w-0 flex-col">
                  <span className="font-medium">{entry.site}</span>
                  <span className="text-muted-foreground">{`Added ${day(entry.setAt)}`}</span>
                </div>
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
        )}

        {canEdit && (
          <form onSubmit={onSubmit} className="flex flex-col gap-3">
            <label htmlFor="video-cookies" className="text-sm font-medium">
              cookies.txt
            </label>
            <p className="text-muted-foreground -mt-2">
              {sites.length > 0
                ? "Paste another site's cookies to add it, or a site's new cookies to update it. The other sites stay as they are."
                : "Paste the cookies here, or choose the file you exported."}
            </p>
            <Textarea
              id="video-cookies"
              rows={5}
              spellCheck={false}
              autoComplete="off"
              value={text}
              onChange={(event) => setText(event.target.value)}
              aria-describedby="video-cookies-check"
              aria-invalid={check ? !check.ok : undefined}
              // Fixed size, lines wrapped: a pasted file's long lines must not widen the dialog.
              className="field-sizing-fixed h-36 min-w-0 font-mono text-xs break-all"
            />
            <p
              id="video-cookies-check"
              aria-live="polite"
              className={check && !check.ok ? "text-destructive" : "text-muted-foreground"}
            >
              {check === null
                ? null
                : check.ok
                  ? `Ready to save for ${listed(Object.keys(check.bySite))}.${
                      check.runOut.length > 0
                        ? ` The cookies for ${listed(check.runOut)} have already run out and will be left out.`
                        : ""
                    }`
                  : check.problem}
            </p>
            <input
              ref={file}
              type="file"
              accept=".txt,.json,text/plain,application/json"
              className="sr-only"
              aria-label="Choose a cookies.txt file"
              onChange={onFile}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy !== null || !check?.ok}>
                {busy === "save" ? "Saving" : "Save cookies"}
              </Button>
              <Button type="button" variant="outline" onClick={() => file.current?.click()}>
                Choose the file
              </Button>
            </div>
          </form>
        )}

        {!canEdit && sites.length === 0 && (
          <p className="text-muted-foreground text-sm">
            No cookies yet. Only a team owner or admin can add them.
          </p>
        )}
      </section>
    </div>
  );
}
