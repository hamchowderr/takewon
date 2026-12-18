"use client";

import { api } from "@convex/_generated/api";
import { useAction } from "convex/react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import { ChatGptLogo } from "@/components/mcp-client-logos";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

import { SettingRow, SettingsSection } from "./settings-shell";

const MANAGE_USAGE = "https://chatgpt.com/settings/usage";

type ChatGptPlan = {
  email: string | null;
  setAt: number;
  models: { slug: string; name: string }[];
} | null;

/**
 * Signing in with ChatGPT, on a self-hosted copy only: the agent can then run on a model of
 * the team's ChatGPT plan (picked under Setup), instead of an API key. OpenAI sends the
 * person back to an address on 127.0.0.1 after they sign in, which won't load on a server
 * copy, so they paste that address here to finish (convex/integrations/chatgptPlan.ts).
 */
export function ChatGptPlanCard({ plan, canEdit }: { plan: ChatGptPlan; canEdit: boolean }) {
  const team = useActiveTeam();
  const start = useAction(api.integrations.chatgptPlan.start);
  const finish = useAction(api.integrations.chatgptPlan.finish);
  const signOut = useAction(api.integrations.chatgptPlan.signOut);
  // Once the sign-in page is open, the field for the address it sends the person to.
  const [started, setStarted] = useState(false);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  // OpenAI asks apps to say once, after the first sign-in, that the plan is now in use.
  const [justSignedIn, setJustSignedIn] = useState(false);

  async function onStart() {
    // Opened before the call returns, so the browser doesn't treat it as a pop-up.
    const tab = window.open("about:blank", "_blank");
    setBusy(true);
    try {
      const { url } = await start({ organizationId: team.id });
      if (tab) tab.location.href = url;
      else window.open(url, "_blank", "noopener");
      setStarted(true);
    } catch (caught) {
      tab?.close();
      toast.error(errorMessage(caught, "The sign-in could not be started. Try again."));
    } finally {
      setBusy(false);
    }
  }

  async function onFinish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!address.trim()) return;
    setBusy(true);
    try {
      await finish({ organizationId: team.id, address });
      setAddress("");
      setStarted(false);
      setJustSignedIn(true);
    } catch (caught) {
      toast.error(errorMessage(caught, "The sign-in could not be finished. Start again."));
    } finally {
      setBusy(false);
    }
  }

  async function onSignOut() {
    setBusy(true);
    try {
      await signOut({ organizationId: team.id });
      setJustSignedIn(false);
      toast.success("Signed out of ChatGPT. The agent is back on its usual model.");
    } catch (caught) {
      toast.error(errorMessage(caught, "Could not sign out. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const since = plan
    ? new Date(plan.setAt).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : null;

  return (
    <SettingsSection
      id="chatgpt-plan"
      description={
        <>
          On your own copy of takewon, the agent can run on your ChatGPT plan instead of an API key.
          Go, Plus, Pro and Business plans work, and what the agent does counts toward your
          plan&apos;s usage limits.
        </>
      }
    >
      {plan && justSignedIn && (
        <div className="bg-muted/60 rounded-lg p-4" role="status">
          <p className="text-sm font-medium">You&apos;re using your ChatGPT plan</p>
          <p className="text-muted-foreground mt-1 text-sm">
            Eligible usage in this app uses your ChatGPT plan. Manage usage in your ChatGPT
            settings.
          </p>
          <div className="mt-3 flex gap-2">
            <Button type="button" size="sm" onClick={() => setJustSignedIn(false)}>
              Got it
            </Button>
            <Button type="button" size="sm" variant="ghost" asChild>
              <a href={MANAGE_USAGE} target="_blank" rel="noreferrer">
                Manage usage
              </a>
            </Button>
          </div>
        </div>
      )}

      {plan && (
        <>
          <SettingRow
            label={plan.email ? `Signed in as ${plan.email}` : "Signed in with ChatGPT"}
            description={`Since ${since}. Pick one of your plan's models under Setup.`}
          >
            <div className="flex gap-2">
              <Button type="button" variant="outline" asChild>
                <a href={MANAGE_USAGE} target="_blank" rel="noreferrer">
                  Manage usage
                </a>
              </Button>
              {canEdit && (
                <Button type="button" variant="ghost" onClick={onSignOut} disabled={busy}>
                  Sign out
                </Button>
              )}
            </div>
          </SettingRow>
          <SettingRow
            label="Models on Your Plan"
            description={
              plan.models.length > 0
                ? plan.models.map((model) => model.name).join(", ")
                : "ChatGPT didn't list any models yet. They show here once it does."
            }
          />
        </>
      )}

      {!plan && canEdit && (
        <SettingRow
          label="ChatGPT"
          description="Opens ChatGPT in a new tab, where you sign in and allow takewon to use your plan."
        >
          <Button
            type="button"
            onClick={onStart}
            disabled={busy}
            data-oai-siwc-button=""
            className="gap-2"
          >
            <ChatGptLogo className="size-4" />
            Continue with ChatGPT
          </Button>
        </SettingRow>
      )}

      {!plan && canEdit && started && (
        <form onSubmit={onFinish}>
          <SettingRow
            label="Then Paste the Address"
            htmlFor="chatgpt-callback"
            description="After you allow it, the tab goes to a page starting with http://127.0.0.1 that won't load. That's expected: copy the whole address from that tab's address bar and paste it here."
          >
            <div className="flex w-full gap-2 sm:w-auto">
              <Input
                id="chatgpt-callback"
                autoComplete="off"
                spellCheck={false}
                placeholder="http://127.0.0.1:1477/auth/callback?code=…"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                className="sm:w-80"
              />
              <Button type="submit" disabled={busy || !address.trim()}>
                {busy ? "Signing in" : "Finish"}
              </Button>
            </div>
          </SettingRow>
        </form>
      )}

      {!plan && !canEdit && (
        <p className="text-muted-foreground text-sm">
          Only a team owner or admin can sign in with ChatGPT.
        </p>
      )}
    </SettingsSection>
  );
}
