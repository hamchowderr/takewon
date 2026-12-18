"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { MAX_EXAMPLE_VIDEOS, type StyleProposal } from "@takewon/automation-core";
import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

const STATUS_WORDS = { working: "Studying…", ready: "Read", failed: "Couldn't read it" } as const;

/** How the example videos are going, until every one has finished. */
function Studying({
  batch,
  onRead,
  onNothing,
}: {
  batch: string;
  onRead: (proposal: StyleProposal) => void;
  onNothing: () => void;
}) {
  const team = useActiveTeam();
  const shown = useQuery(api.style.styleSetup.examples, { organizationId: team.id, batch });

  useEffect(() => {
    if (!shown?.finished) return;
    if (shown.proposal) onRead(shown.proposal as StyleProposal);
    else onNothing();
  }, [shown, onRead, onNothing]);

  return (
    <div className="flex flex-col gap-3" role="status" aria-label="Studying your videos">
      <p className="text-muted-foreground max-w-prose text-sm">
        The toolkit takes frames from each video and finds its cuts, and the agent looks at them
        once. This takes a minute or two.
      </p>
      <ul className="flex flex-col gap-1.5">
        {(shown?.videos ?? []).map((video) => (
          <li key={video.name} className="flex flex-wrap items-baseline gap-x-3 text-sm">
            <span className="font-medium">{video.name}</span>
            <span className="text-muted-foreground">
              {STATUS_WORDS[video.status]}
              {video.status === "failed" && video.error ? `: ${video.error}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The third way in: pick up to three of the team's videos whose look it wants. Each is
 * studied the way Copy a Look studies one, and the board takes the captions, the main
 * colour and the pace from them.
 */
export function FromExamples({
  onRead,
  onNothing,
}: {
  onRead: (proposal: StyleProposal) => void;
  onNothing: () => void;
}) {
  const team = useActiveTeam();
  const uploads = useQuery(api.library.storage.listUploads, { organizationId: team.id });
  const studyExamples = useMutation(api.style.styleSetup.studyExamples);
  const [picked, setPicked] = useState<string[]>([]);
  const [batch, setBatch] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (batch) return <Studying batch={batch} onRead={onRead} onNothing={onNothing} />;

  const videos = (uploads ?? []).filter(
    (upload) =>
      upload.status === "ready" &&
      upload.purpose !== "brand" &&
      upload.contentType.startsWith("video/"),
  );

  function toggle(id: string, on: boolean) {
    setPicked((now) =>
      on ? [...now, id].slice(0, MAX_EXAMPLE_VIDEOS) : now.filter((one) => one !== id),
    );
  }

  async function onStudy() {
    setPending(true);
    try {
      setBatch(
        await studyExamples({
          organizationId: team.id,
          uploadIds: picked as Id<"uploads">[],
        }),
      );
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't start studying those videos. Try again."));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p id="style-examples" className="text-base font-medium">
        Your example videos
      </p>
      <p className="text-muted-foreground max-w-prose text-sm">
        Pick up to {MAX_EXAMPLE_VIDEOS} videos that look the way you want yours to. takewon copies
        their captions, main colour and pace. Nothing is saved until you say so.
      </p>
      {uploads !== undefined && videos.length === 0 ? (
        <p className="text-muted-foreground max-w-prose text-sm">
          You have no videos yet.{" "}
          <Link href="/library" className="text-foreground underline underline-offset-4">
            Add one to your Library
          </Link>
          , then come back.
        </p>
      ) : (
        <ul aria-labelledby="style-examples" className="flex max-w-xl flex-col gap-1">
          {videos.map((upload) => {
            const on = picked.includes(upload._id);
            const full = !on && picked.length >= MAX_EXAMPLE_VIDEOS;
            return (
              <li key={upload._id}>
                <label className="hover:bg-muted flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm has-disabled:opacity-50">
                  <Checkbox
                    checked={on}
                    disabled={full}
                    onCheckedChange={(next) => toggle(upload._id, next === true)}
                  />
                  <span className="min-w-0 truncate">{upload.fileName}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <div>
        <Button onClick={onStudy} disabled={pending || picked.length === 0}>
          {pending ? "Starting…" : "Study my videos"}
        </Button>
      </div>
    </div>
  );
}
