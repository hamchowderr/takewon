"use client";

import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/catalog";

import { SettingsSection } from "./settings-shell";

const longDate = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

/**
 * Emails from takewon itself rather than from a team's work. Product news is a real
 * subscription: Subscribe sends a confirmation link, and it starts once that is clicked
 * (the same double opt-in as the website). Emails about the account always come; alerts are
 * under Notifications.
 */
export function EmailPreferencesCard() {
  const mine = useQuery(api.team.news.mine, {});
  const subscribe = useMutation(api.team.news.subscribeMine);
  const unsubscribe = useMutation(api.team.news.unsubscribeMine);
  const [saving, setSaving] = useState(false);

  if (!mine) return <Skeleton className="h-16 w-full" />;

  const run = async (work: () => Promise<void>) => {
    setSaving(true);
    try {
      await work();
    } catch (error) {
      toast.error(errorMessage(error, "That didn't work. Try again."));
    } finally {
      setSaving(false);
    }
  };
  const ask = () =>
    run(async () => {
      const answer = await subscribe({});
      if (answer === "sent") toast.success(`We sent a confirmation link to ${mine.email}.`);
      else if (answer === "busy")
        toast.error("A link was sent a moment ago. Check your inbox, or try again tomorrow.");
    });
  const stop = (cancel: boolean) =>
    run(async () => {
      await unsubscribe({});
      toast.success(cancel ? "Cancelled. No product news." : "Unsubscribed from product news.");
    });

  return (
    <div className="flex flex-col gap-10">
      <SettingsSection
        title="Product News"
        description={`New features and tips from takewon, a few times a month at most, sent to ${mine.email}. Every email has a link to stop.`}
      >
        <div
          data-news={mine.status}
          className="bg-surface flex flex-col gap-3 rounded-xl px-4 py-3 sm:flex-row sm:items-center"
        >
          <p className="min-w-0 flex-1 text-sm">
            {mine.status === "subscribed" ? (
              <>
                <span className="font-medium">Subscribed</span>
                {mine.since && (
                  <span className="text-muted-foreground"> since {longDate(mine.since)}</span>
                )}
              </>
            ) : mine.status === "pending" ? (
              <>
                <span className="font-medium">Check your inbox.</span>{" "}
                <span className="text-muted-foreground">
                  Open the link we sent to {mine.email} to start.
                </span>
              </>
            ) : (
              <span className="text-muted-foreground">You&apos;re not subscribed.</span>
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            {mine.status === "none" && (
              <Button size="sm" disabled={saving} onClick={() => void ask()}>
                Subscribe
              </Button>
            )}
            {mine.status === "pending" && (
              <>
                <Button size="sm" variant="outline" disabled={saving} onClick={() => void ask()}>
                  Send the link again
                </Button>
                <Button size="sm" variant="ghost" disabled={saving} onClick={() => void stop(true)}>
                  Cancel
                </Button>
              </>
            )}
            {mine.status === "subscribed" && (
              <Button
                size="sm"
                variant="outline"
                disabled={saving}
                onClick={() => void stop(false)}
              >
                Unsubscribe
              </Button>
            )}
          </div>
        </div>
      </SettingsSection>
      <SettingsSection
        title="Always Sent"
        description="Emails about your account, such as password resets, sign-in links and invitations, and rare notices about the service. These can't be switched off. Alerts about your team's work are set above."
      >
        {null}
      </SettingsSection>
    </div>
  );
}
