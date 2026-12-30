"use client";

import { api } from "@convex/_generated/api";
import { GOOGLE_MEET_SCOPES } from "@convex/lib/googleMeet";
import { useAction, useMutation, useQuery } from "convex/react";
import { useCallback } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent } from "@/components/ui/tabs";
import { useActiveTeam } from "@/lib/team-context";
import { linkAccount } from "@/lib/link-account";
import { type SignInResults, useSignInResult } from "@/lib/use-sign-in-result";

import { MeetPastRecordings } from "./google-meet-past";
import { BroughtInMeetings } from "./meeting-recordings";
import { SettingsSection, SettingsTabs } from "./settings-shell";
import { useCardActions } from "./use-card-actions";
import { AlsoConnected, ConnectedAs, SwitchRow } from "./connection-parts";

/** What Settings says when Google sends someone back, by the result in the address. */
const MEET_RESULTS: SignInResults = {
  connected: { ok: true, text: "Your Google Meet is connected" },
  missing_access: {
    ok: false,
    text: "Google did not allow everything needed. Connect again and leave every box ticked.",
  },
  taken: { ok: false, text: "That Google account is already connected to another team." },
  taken_here: {
    ok: false,
    text: "Someone else on the team has already connected that Google account.",
  },
  not_member: { ok: false, text: "You are no longer on this team." },
  not_ready: { ok: false, text: "Google Meet is not set up on this dashboard yet." },
  refused: { ok: false, text: "Google did not finish signing you in. Try again." },
  unreachable: { ok: false, text: "Google could not be reached. Try again in a minute." },
};

/**
 * Google Meet recordings, brought in by themselves. Each person who organizes meetings
 * connects their own Google account once; recordings Meet saves to their Drive then land
 * in the Library, ready to clip.
 */
export function GoogleMeetCard() {
  const team = useActiveTeam();
  const meet = useQuery(api.integrations.googleMeet.forTeam, { organizationId: team.id });
  const attach = useAction(api.integrations.googleMeet.attach);
  const disconnect = useMutation(api.integrations.googleMeet.disconnect);
  const setAutoImport = useMutation(api.integrations.googleMeet.setAutoImport);
  const setIncludeShared = useMutation(api.integrations.googleMeet.setIncludeShared);
  const { busy, run, openSignIn } = useCardActions();

  const attachHere = useCallback(() => attach({ organizationId: team.id }), [attach, team.id]);
  useSignInResult("meet", MEET_RESULTS, attachHere);

  if (meet === undefined) return <Skeleton className="h-40 rounded-xl" />;
  if (meet === null) return null;

  function connect() {
    return openSignIn(
      "connect",
      () =>
        linkAccount(
          "google-workspace",
          "/settings/integrations/google-meet",
          "meet",
          GOOGLE_MEET_SCOPES,
        ),
      "Google could not be opened. Try again.",
    );
  }

  if (!meet.ready) {
    return (
      <SettingsSection data-meet-card>
        <p className="text-muted-foreground text-sm">
          Google Meet is not set up on this dashboard yet. Whoever runs the dashboard sets up its
          Google app once, then everyone on every team can connect their own Google account here.
        </p>
      </SettingsSection>
    );
  }

  const connectButton = (label: string) => (
    <div>
      <Button size="sm" disabled={busy !== null} onClick={connect}>
        {busy === "connect" ? "Opening Google" : label}
      </Button>
    </div>
  );

  return (
    <SettingsSection data-meet-card>
      <SettingsTabs
        label="Google Meet"
        tabs={[
          { id: "connection", label: "Connection" },
          ...(meet.me !== null || meet.imports.length > 0
            ? [{ id: "recordings", label: "Past Recordings" }]
            : []),
        ]}
      >
        <TabsContent value="connection" className="flex flex-col gap-8">
          <section className="flex flex-col gap-3" aria-label="Your Google Account">
            {meet.me ? (
              <>
                <ConnectedAs
                  name={meet.me.googleName}
                  email={meet.me.googleEmail}
                  disabled={busy !== null}
                  onDisconnect={() =>
                    run(
                      "disconnect",
                      () => disconnect({ organizationId: team.id }),
                      "Your Google Meet is disconnected",
                    )
                  }
                />
                {meet.me.signInLost && (
                  <>
                    <p className="text-destructive text-sm">
                      Google stopped accepting this sign-in, so new recordings are not coming in.
                      Connect again to pick up where it left off.
                    </p>
                    {connectButton("Connect Google Meet again")}
                  </>
                )}
                <SwitchRow
                  id="meet-auto"
                  label="Bring In New Recordings by Themselves"
                  checked={meet.me.autoImport}
                  disabled={busy !== null}
                  onChange={(checked) =>
                    run("auto", () =>
                      setAutoImport({ organizationId: team.id, autoImport: checked }),
                    )
                  }
                >
                  When Meet finishes saving a recording of a meeting you organize, its video goes to
                  the Library within a few minutes and starts any automation set to run on an
                  upload.
                </SwitchRow>
                {meet.me.autoImport && (
                  <SwitchRow
                    id="meet-shared"
                    label="Also bring in recordings shared with you"
                    checked={meet.me.includeShared}
                    disabled={busy !== null}
                    onChange={(checked) =>
                      run("shared", () =>
                        setIncludeShared({ organizationId: team.id, includeShared: checked }),
                      )
                    }
                  >
                    Recordings of meetings someone else organized come in too, once they share them
                    with your Google account.
                  </SwitchRow>
                )}
              </>
            ) : (
              <>
                <p className="text-muted-foreground text-sm">
                  Connect the Google account you organize meetings with. The recordings Meet saves
                  to its Drive then come into the Library by themselves, ready to clip and caption.
                </p>
                {connectButton("Connect Google Meet")}
              </>
            )}
            <AlsoConnected others={meet.others} account={(one) => one.googleName} />
          </section>
        </TabsContent>
        <TabsContent value="recordings" className="flex flex-col gap-8">
          {meet.me && <MeetPastRecordings organizationId={team.id} />}

          <BroughtInMeetings service="Google Meet" imports={meet.imports} />
        </TabsContent>
      </SettingsTabs>
    </SettingsSection>
  );
}
