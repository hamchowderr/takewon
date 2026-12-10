"use client";

import { api } from "@convex/_generated/api";
import { useAction, useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { type SignInResults, useSignInResult } from "@/lib/use-sign-in-result";

import { ChannelMeetings } from "./microsoft-channels";
import { BroughtInMeetings, PastRecordings } from "./meeting-recordings";
import { SettingsSection, SettingsTabs } from "./settings-shell";

/** What Settings says when Microsoft sends someone back, by the result in the address. */
const MICROSOFT_RESULTS: SignInResults = {
  connected: { ok: true, text: "Your Microsoft account is connected" },
  shared: { ok: true, text: "Meetings shared with you now come in too" },
  channels: { ok: true, text: "Now pick the channels to bring in" },
  cancelled: { ok: false, text: "Nothing changed: Microsoft was closed before it finished." },
  expired: { ok: false, text: "That took too long. Press the button again." },
  taken: { ok: false, text: "That Microsoft account is already connected to another team." },
  taken_here: {
    ok: false,
    text: "Someone else on the team has already connected that Microsoft account.",
  },
  not_member: { ok: false, text: "You are no longer on this team." },
  not_ready: { ok: false, text: "Microsoft 365 is not set up on this dashboard yet." },
  refused: { ok: false, text: "Microsoft did not finish signing you in. Try again." },
  unreachable: { ok: false, text: "Microsoft could not be reached. Try again in a minute." },
};

type Past = {
  itemId: string;
  driveId?: string;
  shared: boolean;
  topic: string;
  startTime: number;
  minutes: number | null;
  size: number;
  brought: boolean;
};

/**
 * Teams meetings, brought in by themselves. Each person who organizes meetings connects
 * their own Microsoft 365 account once; the recordings Teams saves to their OneDrive then
 * land in the Library, ready to clip.
 */
export function MicrosoftCard() {
  const team = useActiveTeam();
  const ms = useQuery(api.microsoft.forTeam, { organizationId: team.id });
  const startLink = useMutation(api.microsoft.startLink);
  const disconnect = useMutation(api.microsoft.disconnect);
  const setAutoImport = useMutation(api.microsoft.setAutoImport);
  const setIncludeShared = useMutation(api.microsoft.setIncludeShared);
  const listPast = useAction(api.microsoft.pastRecordings);
  const bringIn = useAction(api.microsoft.bringIn);
  const [busy, setBusy] = useState<string | null>(null);
  const [past, setPast] = useState<Past[] | null>(null);

  useSignInResult("microsoft", MICROSOFT_RESULTS);

  if (ms === undefined) return <Skeleton className="h-40 rounded-xl" />;
  if (ms === null) return null;

  async function connect(kind: "connect" | "shared" | "channels" = "connect") {
    setBusy(kind);
    try {
      window.location.assign(
        await startLink({
          organizationId: team.id,
          ...(kind === "shared" ? { shared: true } : {}),
          ...(kind === "channels" ? { channels: true } : {}),
        }),
      );
    } catch (caught) {
      toast.error(errorMessage(caught, "Microsoft could not be opened. Try again."));
      setBusy(null);
    }
  }

  async function run(key: string, work: () => Promise<unknown>, done?: string) {
    setBusy(key);
    try {
      await work();
      if (done) toast.success(done);
    } catch (caught) {
      toast.error(errorMessage(caught, "That did not work. Try again."));
    } finally {
      setBusy(null);
    }
  }

  if (!ms.ready) {
    return (
      <SettingsSection data-microsoft-card>
        <p className="text-muted-foreground text-sm">
          Microsoft 365 is not set up on this dashboard yet. Whoever runs the dashboard sets up its
          Microsoft app once, then everyone on every team can connect their own account here.
        </p>
      </SettingsSection>
    );
  }

  return (
    <SettingsSection data-microsoft-card>
      <SettingsTabs
        label="Microsoft 365"
        tabs={[
          { id: "connection", label: "Connection" },
          ...(ms.me !== null || ms.imports.length > 0
            ? [{ id: "recordings", label: "Past Recordings" }]
            : []),
        ]}
      >
        <TabsContent value="connection" className="flex flex-col gap-8">
          <section className="flex flex-col gap-3" aria-label="Your Microsoft Account">
            {ms.me ? (
              <>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    Connected as <span className="font-medium">{ms.me.msName}</span>
                    {ms.me.msEmail && (
                      <span className="text-muted-foreground"> · {ms.me.msEmail}</span>
                    )}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy !== null}
                    onClick={() =>
                      run(
                        "disconnect",
                        () => disconnect({ organizationId: team.id }),
                        "Your Microsoft account is disconnected",
                      )
                    }
                  >
                    Disconnect
                  </Button>
                </div>
                {ms.me.needsReconnect && (
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-destructive">
                      Microsoft stopped accepting your sign-in, so nothing new comes in.
                    </span>
                    <Button size="sm" disabled={busy !== null} onClick={() => connect()}>
                      Connect Again
                    </Button>
                  </div>
                )}
                <div className="flex items-start gap-3">
                  <Switch
                    id="microsoft-auto"
                    checked={ms.me.autoImport}
                    disabled={busy !== null}
                    onCheckedChange={(checked) =>
                      run("auto", () =>
                        setAutoImport({ organizationId: team.id, autoImport: checked }),
                      )
                    }
                  />
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="microsoft-auto">Bring In New Recordings by Themselves</Label>
                    <p className="text-muted-foreground text-sm">
                      When Teams saves the recording of a meeting you organize to your OneDrive, it
                      goes to the Library and starts any automation set to run on an upload.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Switch
                    id="microsoft-shared"
                    checked={ms.me.includeShared}
                    disabled={busy !== null}
                    onCheckedChange={(checked) =>
                      checked && !ms.me?.sharedGranted
                        ? connect("shared")
                        : run("shared", () =>
                            setIncludeShared({ organizationId: team.id, includeShared: checked }),
                          )
                    }
                  />
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="microsoft-shared">Also bring in meetings shared with me</Label>
                    <p className="text-muted-foreground text-sm">
                      {busy === "shared" && !ms.me.sharedGranted
                        ? "Opening Microsoft to ask for reading files shared with you."
                        : "Recordings of other people's Teams meetings you were in. They arrive within 15 minutes of the meeting ending. The first time, Microsoft asks you to allow reading files shared with you."}
                    </p>
                  </div>
                </div>
              </>
            ) : (
              <>
                <p className="text-muted-foreground text-sm">
                  Connect the Microsoft account you hold Teams meetings with. The recordings Teams
                  saves to your OneDrive then come into the Library by themselves, ready to clip and
                  caption.
                </p>
                <div>
                  <Button size="sm" disabled={busy !== null} onClick={() => connect()}>
                    {busy === "connect" ? "Opening Microsoft" : "Connect Microsoft 365"}
                  </Button>
                </div>
              </>
            )}
            {ms.others.length > 0 && (
              <p className="text-muted-foreground text-sm">
                Also connected on this team:{" "}
                {ms.others
                  .map((one) => (one.memberName ? `${one.memberName} (${one.msName})` : one.msName))
                  .join(", ")}
                .
              </p>
            )}
          </section>

          {ms.me && (
            <section className="flex flex-col gap-3" aria-label="Channel Meetings">
              <p className="text-sm font-medium">Channel Meetings</p>
              <ChannelMeetings
                granted={ms.me.channelsGranted}
                watched={ms.channels}
                opening={busy === "channels"}
                onAllow={() => connect("channels")}
              />
            </section>
          )}
        </TabsContent>
        <TabsContent value="recordings" className="flex flex-col gap-8">
          {ms.me && (
            <PastRecordings
              asking="Asking OneDrive"
              empty={
                ms.me.includeShared
                  ? "No Teams recordings in your OneDrive or shared with you from the last 30 days."
                  : "No Teams recordings in your OneDrive from the last 30 days."
              }
              meetings={
                past?.map((one) => ({
                  ...one,
                  key: `${one.driveId ?? ""}:${one.itemId}`,
                  note: one.shared ? " · Shared with you" : "",
                })) ?? null
              }
              busy={busy}
              onList={() =>
                run("past", async () => setPast(await listPast({ organizationId: team.id })))
              }
              onBring={(meeting) => {
                const found = past?.find(
                  (one) => `${one.driveId ?? ""}:${one.itemId}` === meeting.key,
                );
                if (!found) return;
                run(
                  `bring-${meeting.key}`,
                  async () => {
                    await bringIn({
                      organizationId: team.id,
                      itemId: found.itemId,
                      ...(found.driveId ? { driveId: found.driveId } : {}),
                    });
                    setPast((list) =>
                      (list ?? []).map((one) => (one === found ? { ...one, brought: true } : one)),
                    );
                  },
                  `${meeting.topic} is on its way to the Library`,
                );
              }}
            />
          )}

          <BroughtInMeetings service="Teams" imports={ms.imports} />
        </TabsContent>
      </SettingsTabs>
    </SettingsSection>
  );
}
