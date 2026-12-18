"use client";

import { api } from "@convex/_generated/api";
import type { Edition, Feature, Quotas } from "@takewon/license";
import { useMutation, useQuery } from "convex/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useEffectEvent, useRef, useState } from "react";
import { toast } from "sonner";

import { FreeKeyUnlock } from "@/components/plan/free-key-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/catalog";

import { SettingRow, SettingsLoading, SettingsSection } from "./settings-shell";

/** Where takewon's editions and prices are, for a key to buy or the free one. */
export const PLANS_URL = "https://takewon.com/pricing";

/** Every released version up to a day, newest first; each one's images are tagged sha-<commit>. */
export const versionsUntil = (seconds: number) =>
  `https://github.com/hamchowderr/takewon/commits/main/?until=${new Date(seconds * 1000).toISOString().slice(0, 10)}`;

/** How long before a key's updates end the Plan page says so. */
const NOTICE_SECONDS = 30 * 24 * 60 * 60;

/** The names the pricing page gives each edition. */
const EDITION_NAMES: Record<Edition, string> = {
  community: "Community",
  registered: "Community, Registered",
  paid: "Business",
};

export type PlanView = {
  gates: boolean;
  edition: Edition;
  features: readonly Feature[];
  quotas: Quotas;
  updatesEnded: number | null;
  lockedByUpdates: readonly Feature[];
  key: {
    source: "app" | "setting" | null;
    edition: Edition | null;
    updatesUntil: number | null;
    holder: { name: string; email: string } | null;
    problem: string | null;
  };
  canChange: boolean;
};

export const day = (seconds: number) =>
  new Date(seconds * 1000).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

/** Settings → Plan & Usage: the copy's edition, its licence key, and what it unlocks. */
export function PlanSettings() {
  const plan = useQuery(api.licence.licence.get);
  if (plan === undefined) return <SettingsLoading />;
  if (plan === null) return null;
  return <PlanCard plan={plan} />;
}

export function PlanCard({ plan }: { plan: PlanView }) {
  const setKey = useMutation(api.licence.licence.setKey);
  const removeKey = useMutation(api.licence.licence.removeKey);
  const [entering, setEntering] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const { key } = plan;

  async function activate(value: string) {
    setBusy(true);
    setRefusal(null);
    try {
      const { edition } = await setKey({ key: value });
      setText("");
      setEntering(false);
      toast.success(`Licence key activated. This copy now runs as ${EDITION_NAMES[edition]}.`);
    } catch (caught) {
      // The verifier's own words: what is wrong with the key and what to do.
      setText(value);
      setEntering(true);
      setRefusal(errorMessage(caught, "The key could not be checked. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function onActivate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim()) return;
    await activate(text);
  }

  useKeyFromLink(plan, (linked) => {
    // As n8n's key email does: the Activate button opens this page with the key in the
    // address. A copy with no key turns it on straight away. A copy that already has one
    // waits for Activate, so a link can't quietly swap a working key for another.
    if (key.source) {
      setText(linked);
      setEntering(true);
    } else {
      void activate(linked);
    }
  });

  async function onRemove() {
    setBusy(true);
    try {
      await removeKey({});
      toast.success("Licence key removed.");
    } catch (caught) {
      toast.error(errorMessage(caught, "The key could not be removed. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-10">
      <SettingsSection id="plan" title="Edition">
        <SettingRow label={EDITION_NAMES[plan.edition]} description={editionLine(plan)}>
          {plan.canChange && !entering && (
            <div className="flex gap-2">
              <Button type="button" onClick={() => setEntering(true)}>
                {key.source ? "Change Licence Key" : "Enter Licence Key"}
              </Button>
              <Button asChild variant="outline">
                <a href={PLANS_URL} target="_blank" rel="noreferrer">
                  View Plans
                </a>
              </Button>
              {key.source === "app" && (
                <Button type="button" variant="ghost" onClick={onRemove} disabled={busy}>
                  Remove Key
                </Button>
              )}
            </div>
          )}
        </SettingRow>

        {!entering && <FreeKeyUnlock />}

        <UpdatesNotice plan={plan} />

        {key.problem && !entering && (
          <p className="text-destructive text-sm" role="alert">
            {key.problem}
          </p>
        )}

        {entering && (
          <form onSubmit={onActivate} className="flex flex-col gap-3">
            <label htmlFor="licence-key" className="text-sm font-medium">
              Licence Key
            </label>
            <Textarea
              id="licence-key"
              autoComplete="off"
              spellCheck={false}
              rows={4}
              placeholder="TKW1.…"
              value={text}
              aria-invalid={refusal !== null}
              aria-describedby={refusal ? "licence-key-refusal" : undefined}
              onChange={(event) => {
                setText(event.target.value);
                setRefusal(null);
              }}
              className="font-mono text-xs break-all"
            />
            {refusal && (
              <p id="licence-key-refusal" className="text-destructive text-sm" role="alert">
                {refusal}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="submit" disabled={busy || !text.trim()}>
                {busy ? "Checking" : "Activate"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setEntering(false);
                  setText("");
                  setRefusal(null);
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}

        {!plan.canChange && (
          <p className="text-muted-foreground text-sm">
            Only the person who runs this copy of takewon can change its licence key.
          </p>
        )}
      </SettingsSection>
    </div>
  );
}

/**
 * Hands over a key carried in the page address (`?key=`), once, and takes it out of the
 * address so it isn't left in the history or shared by copying the link. Only for the
 * person who runs the copy: for anyone else the key is dropped unsent.
 */
function useKeyFromLink(plan: PlanView, use: (key: string) => void) {
  const linked = useSearchParams().get("key")?.trim() ?? "";
  const router = useRouter();
  const pathname = usePathname();
  const handled = useRef(false);
  const hand = useEffectEvent((key: string) => {
    router.replace(pathname);
    if (plan.canChange) use(key);
  });
  useEffect(() => {
    if (!linked || handled.current) return;
    handled.current = true;
    hand(linked);
  }, [linked]);
}

/**
 * A version released after the key's updates ended runs without its paid features; say so,
 * and link the versions the key still covers. Within 30 days of the end, say it is coming,
 * so an update doesn't turn features off unannounced.
 */
function UpdatesNotice({ plan }: { plan: PlanView }) {
  // When the page opened; the notice is about weeks, so it need not tick.
  const [now] = useState(() => Date.now() / 1000);
  const link = (until: number) => (
    <a
      href={versionsUntil(until)}
      target="_blank"
      rel="noreferrer"
      className="text-foreground underline underline-offset-2"
    >
      Versions Your Key Covers
    </a>
  );
  if (plan.updatesEnded !== null) {
    return (
      <p className="text-sm" role="status">
        This version came out after your updates ended on {day(plan.updatesEnded)}, so its paid
        features are off. Your data is untouched. Install a version from on or before that day (
        {link(plan.updatesEnded)}), or renew updates.
      </p>
    );
  }
  const until = plan.key.updatesUntil;
  if (!plan.gates || !plan.key.edition || until === null) return null;
  if (until < now || until - now > NOTICE_SECONDS) return null;
  return (
    <p className="text-muted-foreground text-sm" role="status">
      Your updates end on {day(until)}. Versions released after that run without paid features; the
      ones up to then keep them for good ({link(until)}).
    </p>
  );
}

/** The line under the edition: whose key, until when, and where it came from. */
function editionLine(plan: PlanView): string {
  const { key } = plan;
  const parts: string[] = [];
  if (!plan.gates) parts.push("Every feature is on during the beta.");
  if (key.source && key.edition) {
    if (!plan.gates) parts.push(`Your key is for ${EDITION_NAMES[key.edition]}.`);
    if (key.holder) parts.push(`Licensed to ${key.holder.name} (${key.holder.email}).`);
    parts.push(
      key.updatesUntil === null ? "Updates for good." : `Updates until ${day(key.updatesUntil)}.`,
    );
    if (key.source === "setting") parts.push("Set on the server (TAKEWON_LICENSE_KEY).");
  } else if (plan.gates && !key.source) {
    parts.push("No licence key. Paid features are off.");
  }
  return parts.join(" ");
}
