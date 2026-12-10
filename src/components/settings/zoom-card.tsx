"use client";

import { api } from "@convex/_generated/api";
import { useAction, useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { Building2, User } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import { type SignInResults, useSignInResult } from "@/lib/use-sign-in-result";

import { BroughtInMeetings, PastRecordings } from "./meeting-recordings";
import { SettingsSection, SettingsTabs } from "./settings-shell";

/** What Settings says when Zoom sends someone back, by the result in the address. */
const ZOOM_RESULTS: SignInResults = {
  connected: { ok: true, text: "Your Zoom is connected" },
  account_connected: {
    ok: true,
    text: "The whole Zoom account is connected. Every host's recordings now come in",
  },
  account_taken: {
    ok: false,
    text: "That Zoom account is already connected as a whole to another team.",
  },
  not_manager: {
    ok: false,
    text: "Only a team owner or admin can connect a whole Zoom account.",
  },
  cancelled: { ok: false, text: "Nothing changed: Zoom was closed before it finished." },
  expired: { ok: false, text: "That took too long. Press the button again." },
  taken: { ok: false, text: "That Zoom account is already connected to another team." },
  taken_here: {
    ok: false,
    text: "Someone else on the team has already connected that Zoom account.",
  },
  not_member: { ok: false, text: "You are no longer on this team." },
  not_ready: { ok: false, text: "Zoom is not set up on this dashboard yet." },
  refused: { ok: false, text: "Zoom did not finish signing you in. Try again." },
  unreachable: { ok: false, text: "Zoom could not be reached. Try again in a minute." },
};

type Past = {
  meetingUuid: string;
  topic: string;
  startTime: number;
  minutes: number | null;
  size: number;
  brought: boolean;
};

/**
 * Zoom meetings, brought in by themselves. Each person who hosts meetings connects their
 * own Zoom once; their finished cloud recordings then land in the Library, ready to clip.
 */
export function ZoomCard() {
  const team = useActiveTeam();
  const zoom = useQuery(api.zoom.forTeam, { organizationId: team.id });
  const startLink = useMutation(api.zoom.startLink);
  const disconnect = useMutation(api.zoom.disconnect);
  const setAutoImport = useMutation(api.zoom.setAutoImport);
  const listPast = useAction(api.zoom.pastRecordings);
  const bringIn = useAction(api.zoom.bringIn);
  const [busy, setBusy] = useState<string | null>(null);
  const [past, setPast] = useState<Past[] | null>(null);

  useSignInResult("zoom", ZOOM_RESULTS);

  if (zoom === undefined) return <Skeleton className="h-40 rounded-xl" />;
  if (zoom === null) return null;

  async function connect(wholeAccount = false) {
    setBusy(wholeAccount ? "connect-account" : "connect");
    try {
      window.location.assign(
        await startLink({
          organizationId: team.id,
          ...(wholeAccount ? { wholeAccount: true } : {}),
        }),
      );
    } catch (caught) {
      toast.error(errorMessage(caught, "Zoom could not be opened. Try again."));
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

  if (!zoom.ready) {
    return (
      <SettingsSection data-zoom-card>
        <p className="text-muted-foreground text-sm">
          Zoom is not set up on this dashboard yet. Whoever runs the dashboard sets up its Zoom app
          once, then everyone on every team can connect their own Zoom here.
        </p>
      </SettingsSection>
    );
  }

  return (
    <SettingsSection data-zoom-card>
      <SettingsTabs
        label="Zoom"
        tabs={[
          { id: "connection", label: "Connection" },
          ...(zoom.me !== null || zoom.wholeAccount !== null || zoom.imports.length > 0
            ? [{ id: "recordings", label: "Past Recordings" }]
            : []),
        ]}
      >
        <TabsContent value="connection">
          <div className="divide-border flex flex-col divide-y rounded-lg border">
            <section aria-label="Your Zoom" className="flex flex-col gap-3 p-4">
              <Item className="p-0">
                <ItemMedia className="bg-muted text-foreground size-9 rounded-md">
                  <User className="size-4" />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle className="flex-wrap">
                    Your Zoom
                    {zoom.me && <Badge variant="secondary">Connected</Badge>}
                  </ItemTitle>
                  <ItemDescription className="line-clamp-none">
                    {zoom.me ? (
                      <>
                        Connected as{" "}
                        <span className="text-foreground font-medium">{zoom.me.zoomName}</span>
                        {zoom.me.zoomEmail && <> · {zoom.me.zoomEmail}</>}
                      </>
                    ) : (
                      "Cloud recordings of meetings you host come into the Library by themselves."
                    )}
                  </ItemDescription>
                </ItemContent>
                <ItemActions className="basis-full pl-[2.875rem] sm:basis-auto sm:pl-0">
                  {zoom.me ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy !== null}
                      onClick={() =>
                        run(
                          "disconnect",
                          () => disconnect({ organizationId: team.id }),
                          "Your Zoom is disconnected",
                        )
                      }
                    >
                      Disconnect
                    </Button>
                  ) : (
                    <Button size="sm" disabled={busy !== null} onClick={() => connect()}>
                      {busy === "connect" ? "Opening Zoom" : "Connect Zoom"}
                    </Button>
                  )}
                </ItemActions>
              </Item>
              {zoom.me && (
                <div className="bg-muted/50 flex items-start gap-3 rounded-md p-3">
                  <Switch
                    id="zoom-auto"
                    checked={zoom.me.autoImport}
                    disabled={busy !== null}
                    onCheckedChange={(checked) =>
                      run("auto", () =>
                        setAutoImport({ organizationId: team.id, autoImport: checked }),
                      )
                    }
                  />
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="zoom-auto">Bring In New Recordings by Themselves</Label>
                    <p className="text-muted-foreground text-sm">
                      When Zoom finishes a cloud recording of a meeting you host, its video goes to
                      the Library and starts any automation set to run on an upload.
                    </p>
                  </div>
                </div>
              )}
              {zoom.others.length > 0 && (
                <p className="text-muted-foreground text-sm">
                  Also connected on this team:{" "}
                  {zoom.others
                    .map((one) =>
                      one.memberName ? `${one.memberName} (${one.zoomName})` : one.zoomName,
                    )
                    .join(", ")}
                  .
                </p>
              )}
            </section>

            {zoom.accountReady && (
              <section aria-label="Whole Zoom Account (Admin)" className="flex flex-col gap-3 p-4">
                <Item className="p-0">
                  <ItemMedia className="bg-muted text-foreground size-9 rounded-md">
                    <Building2 className="size-4" />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle className="flex-wrap">
                      Whole Zoom Account
                      <Badge variant="outline">Admin</Badge>
                      {zoom.wholeAccount && <Badge variant="secondary">Connected</Badge>}
                    </ItemTitle>
                    <ItemDescription className="line-clamp-none">
                      {zoom.wholeAccount ? (
                        <>
                          Every host&apos;s recordings come in. Connected by{" "}
                          <span className="text-foreground font-medium">
                            {zoom.wholeAccount.memberName ?? zoom.wholeAccount.zoomName}
                          </span>
                          {zoom.wholeAccount.zoomEmail && <> · {zoom.wholeAccount.zoomEmail}</>}
                        </>
                      ) : (
                        <>
                          Every host&apos;s recordings come in, once a Zoom admin connects the
                          takewon for Admins app in Zoom.
                        </>
                      )}
                    </ItemDescription>
                  </ItemContent>
                  <ItemActions className="basis-full pl-[2.875rem] sm:basis-auto sm:pl-0">
                    {zoom.wholeAccount ? (
                      (zoom.canManage || zoom.wholeAccount.mine) && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy !== null}
                          onClick={() =>
                            run(
                              "disconnect-account",
                              () => disconnect({ organizationId: team.id, wholeAccount: true }),
                              "The whole Zoom account is disconnected",
                            )
                          }
                        >
                          Disconnect
                        </Button>
                      )
                    ) : zoom.canManage ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy !== null}
                        onClick={() => connect(true)}
                      >
                        {busy === "connect-account" ? "Opening Zoom" : "Connect Whole Zoom Account"}
                      </Button>
                    ) : (
                      <span className="text-muted-foreground text-sm">
                        Ask a team owner or admin to connect it.
                      </span>
                    )}
                  </ItemActions>
                </Item>
              </section>
            )}
          </div>
        </TabsContent>
        <TabsContent value="recordings" className="flex flex-col gap-8">
          {(zoom.me || zoom.wholeAccount) && (
            <PastRecordings
              asking="Asking Zoom"
              empty="No cloud recordings in the last 30 days."
              meetings={past?.map((one) => ({ ...one, key: one.meetingUuid })) ?? null}
              busy={busy}
              onList={() =>
                run("past", async () => setPast(await listPast({ organizationId: team.id })))
              }
              onBring={(meeting) =>
                run(
                  `bring-${meeting.key}`,
                  async () => {
                    await bringIn({ organizationId: team.id, meetingUuid: meeting.key });
                    setPast((list) =>
                      (list ?? []).map((one) =>
                        one.meetingUuid === meeting.key ? { ...one, brought: true } : one,
                      ),
                    );
                  },
                  `${meeting.topic} is on its way to the Library`,
                )
              }
            />
          )}

          <BroughtInMeetings service="Zoom" imports={zoom.imports} />
        </TabsContent>
      </SettingsTabs>
    </SettingsSection>
  );
}
