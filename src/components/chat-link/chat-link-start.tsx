"use client";

import { api } from "@convex/_generated/api";
import { useMutation } from "convex/react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

export const CHAT_LINK_APPS = ["slack", "discord", "telegram", "teams"] as const;
export type ChatLinkApp = (typeof CHAT_LINK_APPS)[number];

const NAMES: Record<ChatLinkApp, string> = {
  slack: "Slack",
  discord: "Discord",
  telegram: "Telegram",
  teams: "Microsoft Teams",
};

/**
 * Where a chat app's bot sends someone it doesn't know yet. They are signed in here, so
 * this only has to prove which account on the chat app is theirs: it opens that app's own
 * sign-in (Sign in with Slack, Discord, Microsoft) or the bot's Start link in Telegram,
 * and the account is linked to them on the team the bot is in.
 */
export function ChatLinkStart({ app }: { app: ChatLinkApp }) {
  const team = useActiveTeam();
  const wanted = useSearchParams().get("team");
  const slack = useMutation(api.slackOAuth.start);
  const discord = useMutation(api.discord.startLink);
  const telegram = useMutation(api.telegram.startLink);
  const teams = useMutation(api.microsoftTeams.startLink);
  const [problem, setProblem] = useState<string | null>(null);
  const started = useRef(false);
  const name = NAMES[app];

  // The bot knows which team it is in; switch to it first. Someone not on that team
  // can't switch, and is told so.
  const onTeam = !wanted || wanted === team.id;
  useEffect(() => {
    if (onTeam || !wanted) return;
    let cancelled = false;
    void authClient.organization.setActive({ organizationId: wanted }).then((result) => {
      if (!cancelled && result.error) {
        setProblem(
          `You're not on the team that uses this ${name} yet. Ask a team owner to invite you.`,
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [onTeam, wanted, name]);

  const go = async () => {
    setProblem(null);
    try {
      const organizationId = team.id;
      const url =
        app === "slack"
          ? await slack({ organizationId, kind: "person" })
          : app === "discord"
            ? await discord({ organizationId, kind: "person" })
            : app === "telegram"
              ? await telegram({ organizationId, kind: "person" })
              : await teams({ organizationId, kind: "person" });
      window.location.assign(url);
    } catch (error) {
      setProblem(errorMessage(error, "That did not work. Try again."));
    }
  };

  useEffect(() => {
    if (!onTeam || started.current) return;
    started.current = true;
    void go();
    // Once, as soon as the right team is in use.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onTeam]);

  return (
    <div className="mx-auto flex max-w-md flex-col items-start gap-3 px-6 py-16">
      <h1 className="text-lg font-semibold">Connect your {name}</h1>
      {problem ? (
        <>
          <p className="text-sm text-muted-foreground" role="alert">
            {problem}
          </p>
          {onTeam ? (
            <Button onClick={() => void go()} variant="outline">
              Try again
            </Button>
          ) : null}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Taking you to {name} to confirm it&apos;s you, then back here. After that, write to the
          bot again and it will know you on {team.name}.
        </p>
      )}
    </div>
  );
}
