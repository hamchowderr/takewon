"use client";

import { useStandalone } from "@/hooks/use-narrow";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useAction, useMutation, useQuery } from "convex/react";
import { ArrowRight, Loader2, Scissors, UploadCloud } from "lucide-react";
import Link from "next/link";
import * as analytics from "@/lib/analytics";
import { useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";

import { AppTile, type ConnectedApp } from "@/components/brand-logos";
import { FileRuns } from "@/components/library/file-runs";
import { Button } from "@/components/ui/button";
import { UploadingRow } from "@/components/uploads/upload-media";
import { errorMessage } from "@/lib/catalog";
import { useSendFile } from "@/lib/send-file";

import { Heading, type Made, MadeList } from "./content-goals-parts";

/** The last screen: one recording in, and the runs it starts as they begin. */
export function FirstUpload({
  organizationId,
  made,
  meetings,
  onFinish,
}: {
  organizationId: string;
  made: Made[];
  /** The team records in online meetings, so connecting a meeting app is offered too. */
  meetings: boolean;
  onFinish: () => void;
}) {
  const startUpload = useAction(api.library.storage.startUpload);
  const sendFile = useSendFile();
  const finishUpload = useMutation(api.library.storage.finishUpload);
  const removeUpload = useMutation(api.library.storage.removeUpload);
  const input = useRef<HTMLInputElement>(null);
  const [going, setGoing] = useState<{ name: string; percent: number } | null>(null);
  const [uploaded, setUploaded] = useState<{
    id: Id<"uploads">;
    name: string;
    welcome?: boolean;
  } | null>(null);
  const [dragging, setDragging] = useState(false);
  const on = made.filter((each) => each.on);

  async function send(file: File) {
    let uploadId: Id<"uploads"> | null = null;
    try {
      const started = await startUpload({
        organizationId,
        fileName: file.name,
        contentType: file.type,
        size: file.size,
      });
      uploadId = started.uploadId;
      setGoing({ name: file.name, percent: 0 });
      await sendFile(started, file, (percent) => setGoing({ name: file.name, percent }));
      await finishUpload({ uploadId: started.uploadId });
      if (analytics.analyticsConfigured) analytics.capture("onboarding_first_upload_completed");
      setUploaded({ id: started.uploadId, name: file.name });
    } catch (caught) {
      if (uploadId) await removeUpload({ uploadId });
      toast.error(
        errorMessage(
          caught,
          `${file.name} did not upload. Check your bucket's CORS rule allows PUT from this site.`,
        ),
      );
    } finally {
      setGoing(null);
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) void send(file);
  }

  return (
    <>
      <Heading title="Start with a video">
        Watch a quick hello, then edit this video to try things out, or upload a recording of your
        own. It goes into your content library and is transcribed, so you can search for what was
        said.
        {on.length > 0 && " The automations you picked show on it, ready to run with one press."}
      </Heading>

      <MadeList made={made} />

      {uploaded?.welcome ? (
        <WelcomeCopy organizationId={organizationId} uploadId={uploaded.id} runs={on.length > 0} />
      ) : uploaded ? (
        <section
          aria-label="What your upload started"
          className="bg-surface grid gap-3 rounded-xl p-4"
        >
          <p className="text-sm">
            <span className="font-medium">{uploaded.name}</span> is in your library.
          </p>
          {on.length > 0 && <FileRuns uploadId={uploaded.id} />}
        </section>
      ) : going ? (
        <UploadingRow name={going.name} percent={going.percent} />
      ) : (
        <>
          <WelcomeVideo
            organizationId={organizationId}
            onStarted={(id) => setUploaded({ id, name: WELCOME_NAME, welcome: true })}
          />
          <h2 className="text-sm font-medium">Or upload your own</h2>
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            data-dragging={dragging}
            className="bg-surface data-[dragging=true]:bg-accent/50 flex flex-col items-center gap-3 rounded-xl p-8 text-center transition-colors"
          >
            <UploadCloud className="text-muted-foreground size-8" aria-hidden="true" />
            <p className="text-sm">Drop a recording here, or choose it from your computer.</p>
            <p className="text-muted-foreground max-w-sm text-sm text-pretty">
              Start with one about 5 minutes long, so you have something to work with in a few
              minutes. Longer recordings work too; they just take a bit longer.
            </p>
            <input
              ref={input}
              type="file"
              accept="video/*,audio/*"
              className="sr-only"
              aria-label="Choose a recording to upload"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void send(file);
                event.target.value = "";
              }}
            />
            <Button size="sm" onClick={() => input.current?.click()}>
              Choose a recording
            </Button>
          </div>
        </>
      )}

      {meetings && <MeetingApps />}

      <div className="flex justify-end">
        {uploaded ? (
          <Button onClick={onFinish}>
            Go to the dashboard
            <ArrowRight />
          </Button>
        ) : (
          <Button variant="ghost" onClick={onFinish} disabled={going !== null}>
            Skip for now
          </Button>
        )}
      </div>
    </>
  );
}

const WELCOME_NAME = "Welcome to takewon";

/**
 * The welcome video, set on Platform Admin (a placeholder until then). Editing it brings a
 * copy into the team's library, so a new team has something to try things on before its own
 * recordings come in.
 */
function WelcomeVideo({
  organizationId,
  onStarted,
}: {
  organizationId: string;
  onStarted: (uploadId: Id<"uploads">) => void;
}) {
  const video = useQuery(api.library.welcomeVideo.get, {});
  const startWith = useMutation(api.library.welcomeVideo.startWith);
  const [starting, setStarting] = useState(false);
  if (!video) return null;

  async function edit() {
    setStarting(true);
    try {
      onStarted(await startWith({ organizationId }));
      if (analytics.analyticsConfigured) analytics.capture("onboarding_welcome_video_edited");
    } catch (caught) {
      toast.error(errorMessage(caught, "The video did not come into your library. Try again."));
      setStarting(false);
    }
  }

  return (
    <section aria-label="Welcome video" className="grid gap-3">
      <video
        src={video.url}
        controls
        playsInline
        preload="metadata"
        className="bg-muted aspect-video w-full rounded-xl"
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground text-sm">
          Edit a copy of it to see what takewon does with a recording.
        </p>
        <Button size="sm" onClick={() => void edit()} disabled={starting}>
          {starting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Scissors />}
          Edit This Video
        </Button>
      </div>
    </section>
  );
}

/** The welcome video's copy coming into the library, then a way to open it. */
function WelcomeCopy({
  organizationId,
  uploadId,
  runs,
}: {
  organizationId: string;
  uploadId: Id<"uploads">;
  runs: boolean;
}) {
  const progress = useQuery(api.library.welcomeVideo.progress, { organizationId, uploadId });
  return (
    <section
      aria-label="Your copy of the welcome video"
      className="bg-surface grid gap-3 rounded-xl p-4"
    >
      {progress?.status === "failed" ? (
        <p className="text-sm">{progress.error}</p>
      ) : progress?.status === "ready" && progress.itemId ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">
            <span className="font-medium">{WELCOME_NAME}</span> is in your library.
          </p>
          <Button size="sm" variant="outline" asChild>
            <Link href={`/library/${progress.itemId}`}>
              Open It
              <ArrowRight />
            </Link>
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground flex items-center gap-2 text-sm" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Bringing {WELCOME_NAME} into your library…
        </p>
      )}
      {runs && progress?.status === "ready" && <FileRuns uploadId={uploadId} />}
    </section>
  );
}

// Teams recordings come in through the Microsoft 365 connection (Settings, Microsoft 365),
// so the Teams tile, with the Teams logo, opens that page.
const MEETING_APPS = [
  { app: "zoom", tile: "zoom", name: "Zoom" },
  { app: "google-meet", tile: "google-meet", name: "Google Meet" },
  { app: "microsoft", tile: "teams", name: "Microsoft Teams" },
] as const satisfies readonly { app: ConnectedApp; tile: ConnectedApp; name: string }[];

/**
 * For teams that record calls: connect a meeting app and each recording comes in by itself,
 * like an upload. Each opens its page in a new tab, so setting up stays where it is.
 */
function MeetingApps() {
  const standalone = useStandalone();
  return (
    <section aria-labelledby="meeting-apps" className="grid gap-3">
      <div className="grid gap-1">
        <h2 id="meeting-apps" className="text-sm font-medium">
          Record your sessions on a call?
        </h2>
        <p className="text-muted-foreground text-sm">
          Connect your meeting app and each recording comes in by itself, like an upload.
        </p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-3">
        {MEETING_APPS.map(({ app, tile, name }) => (
          <li key={app}>
            <a
              href={`/settings/integrations/${app}`}
              {...(standalone
                ? { "aria-label": `Connect ${name}` }
                : {
                    target: "_blank",
                    rel: "noreferrer",
                    "aria-label": `Connect ${name} (opens in a new tab)`,
                  })}
              className="bg-surface hover:bg-muted flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors"
            >
              <AppTile app={tile} small />
              {name}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
