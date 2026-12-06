"use client";

import { api } from "@convex/_generated/api";
import {
  type Edition,
  FEATURE_LABELS,
  type Feature,
  PAID_FEATURES,
  type Quotas,
  REGISTERED_FEATURES,
  UNLIMITED,
} from "@takewon/license";
import { useMutation, useQuery } from "convex/react";
import { Check, Minus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/catalog";

import { SettingRow, SettingsLoading, SettingsSection } from "./settings-shell";

/** Where takewon's editions and prices are, for a key to buy or the free one. */
export const PLANS_URL = "https://takewon.com/pricing";

/** The names the pricing page gives each edition. */
export const EDITION_NAMES: Record<Edition, string> = {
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

const limit = (n: number) => (n === UNLIMITED ? "No limit" : String(n));

/** Settings → Plan & Usage: the copy's edition, its licence key, and what it unlocks. */
export function PlanSettings() {
  const plan = useQuery(api.licence.get);
  if (plan === undefined) return <SettingsLoading />;
  if (plan === null) return null;
  return <PlanCard plan={plan} />;
}

export function PlanCard({ plan }: { plan: PlanView }) {
  const setKey = useMutation(api.licence.setKey);
  const removeKey = useMutation(api.licence.removeKey);
  const [entering, setEntering] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const { key } = plan;

  async function onActivate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setRefusal(null);
    try {
      const { edition } = await setKey({ key: text });
      setText("");
      setEntering(false);
      toast.success(`Licence key activated. This copy now runs as ${EDITION_NAMES[edition]}.`);
    } catch (caught) {
      // The verifier's own words: what is wrong with the key and what to do.
      setRefusal(errorMessage(caught, "The key could not be checked. Try again."));
    } finally {
      setBusy(false);
    }
  }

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
              {key.source === "app" && (
                <Button type="button" variant="ghost" onClick={onRemove} disabled={busy}>
                  Remove Key
                </Button>
              )}
            </div>
          )}
        </SettingRow>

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

      <SettingsSection
        title="Features"
        description={
          <>
            Every editing step, webhook and MCP connection is free in every edition. Compare
            editions on{" "}
            <a
              href={PLANS_URL}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2"
            >
              takewon.com
            </a>
            .
          </>
        }
      >
        <FeatureList title="With a Free Key" features={REGISTERED_FEATURES} plan={plan} />
        <FeatureList title="With a Business Key" features={PAID_FEATURES} plan={plan} />
      </SettingsSection>

      <SettingsSection title="Limits">
        <SettingRow label="People in One Team">
          <span className="text-sm tabular-nums">{limit(plan.quotas.membersPerTeam)}</span>
        </SettingRow>
        <SettingRow label="Teams One Person Can Be On">
          <span className="text-sm tabular-nums">{limit(plan.quotas.teamsPerUser)}</span>
        </SettingRow>
      </SettingsSection>
    </div>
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
    if (plan.updatesEnded !== null) {
      const ended = day(plan.updatesEnded);
      parts.push(
        `This version came out after your updates ended, so its paid features are off. Install a version released on or before ${ended}, or renew updates.`,
      );
    }
  } else if (plan.gates && !key.source) {
    parts.push("No licence key. Paid features are off.");
  }
  return parts.join(" ");
}

function FeatureList({
  title,
  features,
  plan,
}: {
  title: string;
  features: readonly Feature[];
  plan: PlanView;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-muted-foreground text-xs font-medium">{title}</h3>
      <ul className="flex flex-col gap-2">
        {features.map((feature) => {
          const on = plan.features.includes(feature);
          return (
            <li key={feature} className="flex items-center gap-2 text-sm">
              {on ? (
                <Check aria-hidden className="text-foreground size-4" />
              ) : (
                <Minus aria-hidden className="text-muted-foreground size-4" />
              )}
              <span className={on ? undefined : "text-muted-foreground"}>
                {FEATURE_LABELS[feature]}
              </span>
              <span className="sr-only">{on ? "(on)" : "(off)"}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
