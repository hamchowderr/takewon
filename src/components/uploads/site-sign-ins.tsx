"use client";

import { api } from "@convex/_generated/api";
import { useAction, useMutation, useQuery } from "convex/react";
import { KeyRound } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ChangeEvent, type FormEvent, type ReactNode, useRef, useState } from "react";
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
 * Settings: they connect no app. Kept encrypted, and shown afterwards by site only.
 */
export function SiteSignIns() {
  const team = useActiveTeam();
  const settings = useQuery(api.teamSettings.get, { organizationId: team.id });
  if (!settings) return <Skeleton className="h-40 rounded-xl" />;
  return <CookiesForm cookies={settings.videoCookies} canEdit={settings.canEdit} />;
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

function CookiesForm({
  cookies,
  canEdit,
}: {
  cookies: { sites: string[]; setAt: number } | null;
  canEdit: boolean;
}) {
  const team = useActiveTeam();
  const save = useAction(api.videoCookies.set);
  const remove = useMutation(api.videoCookies.remove);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const editing = canEdit && (cookies === null || replacing);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    try {
      const saved = await save({ organizationId: team.id, text });
      setText("");
      setReplacing(false);
      toast.success(`Saved. Links from ${saved.sites.join(", ")} now go in signed in.`);
    } catch (caught) {
      toast.error(errorMessage(caught, "The cookies could not be saved. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (chosen) setText(await chosen.text());
  }

  async function onRemove() {
    setBusy(true);
    try {
      await remove({ organizationId: team.id });
      toast.success("Your cookies are removed.");
    } catch (caught) {
      toast.error(errorMessage(caught, "The cookies could not be removed. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const added = cookies
    ? new Date(cookies.setAt).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : null;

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
            . Use an account made for this rather than your own: a site may sign it out when a
            server uses it. Cookies run out after a while; export them again when links stop
            working.
          </>
        </p>
        {cookies && !replacing && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="font-medium">{`For ${cookies.sites.join(", ")}`}</p>
              <p className="text-muted-foreground">{`Added ${added}. Kept encrypted, and only the sites they are for are ever shown.`}</p>
            </div>
            {canEdit && (
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setReplacing(true)}>
                  Replace
                </Button>
                <Button type="button" variant="ghost" onClick={onRemove} disabled={busy}>
                  Remove
                </Button>
              </div>
            )}
          </div>
        )}

        {editing && (
          <form onSubmit={onSubmit} className="flex flex-col gap-3">
            <label htmlFor="video-cookies" className="text-sm font-medium">
              cookies.txt
            </label>
            <Textarea
              id="video-cookies"
              rows={5}
              spellCheck={false}
              autoComplete="off"
              value={text}
              onChange={(event) => setText(event.target.value)}
              // Fixed size, lines wrapped: a pasted file's long lines must not widen the dialog.
              className="field-sizing-fixed h-36 min-w-0 font-mono text-xs break-all"
            />
            <input
              ref={file}
              type="file"
              accept=".txt,text/plain"
              className="sr-only"
              aria-label="Choose a cookies.txt file"
              onChange={onFile}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy || !text.trim()}>
                {busy ? "Saving" : "Save cookies"}
              </Button>
              <Button type="button" variant="outline" onClick={() => file.current?.click()}>
                Choose the file
              </Button>
              {replacing && (
                <Button type="button" variant="ghost" onClick={() => setReplacing(false)}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        )}

        {!canEdit && cookies === null && (
          <p className="text-muted-foreground text-sm">
            No cookies yet. Only a team owner or admin can add them.
          </p>
        )}
      </section>
    </div>
  );
}
