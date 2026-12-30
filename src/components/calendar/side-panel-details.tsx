"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { DeliverableStatus } from "@convex/lib/packages";
import { CALENDAR_PLATFORMS } from "@takewon/automation-core";
import { useMutation } from "convex/react";
import { Clapperboard, ListOrdered, Trash2 } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import { StatusIcon, statusLabel } from "@/components/projects/slot-status";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Segmented } from "@/components/ui/segmented";
import { useActiveTeam } from "@/lib/team-context";

import { dayAndTime, DUE_HOUR, fromInputValue, toInputValue } from "./dates";
import type { Due, Post } from "./entries";
import { type LibraryFile, LibraryPicker, PickedFiles } from "./library-picker";
import { movePostLocally, setDueLocally } from "./optimistic";
import { attempt, type Client, ClientSelect, Field, PlatformSelect } from "./side-panel-parts";

type When = "queue" | "later" | "time";

const POST_STATUSES = [
  { value: "planned", label: "Planned" },
  { value: "approved", label: "Approved" },
  { value: "posted", label: "Posted" },
] as const;

export function AddPost({
  start,
  clients,
  onDone,
}: {
  start: { at?: number; platform?: string };
  clients: Client[];
  onDone: (postIds: Id<"calendarPosts">[]) => void;
}) {
  const team = useActiveTeam();
  const add = useMutation(api.storyboards.calendar.addPost);
  const addMany = useMutation(api.storyboards.calendar.addPosts);
  const [title, setTitle] = useState("");
  const [platform, setPlatform] = useState(start.platform ?? CALENDAR_PLATFORMS[0].id);
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [clientId, setClientId] = useState("");
  const [when, setWhen] = useState<When>(start.at ? "time" : "queue");
  const [at, setAt] = useState(start.at ? toInputValue(start.at) : "");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    let postIds: Id<"calendarPosts">[] = [];
    const time = when === "time" ? fromInputValue(at) : null;
    if (when === "time" && time === null) {
      toast.error("Pick a day and time.");
      setPending(false);
      return;
    }
    const shared = {
      organizationId: team.id,
      platform,
      at: time,
      queue: when === "queue",
      ...(clientId ? { clientId: clientId as Id<"clients"> } : {}),
    };
    await attempt(async () => {
      postIds =
        files.length > 0
          ? await addMany({
              ...shared,
              ...(title.trim() ? { title } : {}),
              itemIds: files.map((file) => file._id),
            })
          : [await add({ ...shared, title })];
    }, "The post could not be added.");
    setPending(false);
    if (postIds.length > 0) onDone(postIds);
  }

  return (
    <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <span id="post-files" className="text-sm font-medium">
          From Your Library
        </span>
        {files.length > 0 && (
          <PickedFiles
            files={files}
            onRemove={(file) =>
              setFiles((current) => current.filter((entry) => entry._id !== file._id))
            }
          />
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-describedby="post-files"
          className="self-start"
          onClick={() => setChoosing(true)}
        >
          <Clapperboard />
          {files.length === 0 ? "Choose Videos" : "Change Videos"}
        </Button>
        <p className="text-muted-foreground text-xs">
          {files.length > 1
            ? "Each one becomes its own post, named after its file unless a title is given."
            : "Optional. A post takes its file's name when the title is left empty."}
        </p>
        {choosing && (
          <LibraryPicker picked={files} onPick={setFiles} onClose={() => setChoosing(false)} />
        )}
      </div>
      <Field id="post-title" label="Title">
        <Input
          id="post-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={files.length > 0 ? files[0].title : "Episode 12 teaser"}
        />
      </Field>
      <Field id="post-platform" label="Where">
        <PlatformSelect id="post-platform" value={platform} onChange={setPlatform} />
      </Field>
      {clients.length > 0 && (
        <Field id="post-client" label="For">
          <ClientSelect
            id="post-client"
            clients={clients}
            value={clientId}
            onChange={setClientId}
            none="The team"
          />
        </Field>
      )}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">When</legend>
        <RadioGroup
          value={when}
          onValueChange={(next) => setWhen(next as typeof when)}
          aria-label="When"
          className="gap-1.5"
        >
          {(
            [
              ["queue", "Next Free Slot"],
              ["later", "Not Scheduled Yet"],
              ["time", "Pick A Time"],
            ] as const
          ).map(([value, label]) => (
            <label
              key={value}
              className="choice-tile has-focus-visible:ring-ring/50 flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-sm has-focus-visible:ring-3"
            >
              <RadioGroupItem value={value} />
              {label}
            </label>
          ))}
        </RadioGroup>
        {when === "time" && <DateTimePicker label="Day and time" value={at} onChange={setAt} />}
      </fieldset>
      <Button type="submit" size="sm" disabled={pending} className="self-start">
        {files.length > 1 ? `Add ${files.length} Posts` : "Add Post"}
      </Button>
    </form>
  );
}

export function PostDetails({ post, onClose }: { post: Post; onClose: () => void }) {
  const move = useMutation(api.storyboards.calendar.movePost).withOptimisticUpdate(movePostLocally);
  const queue = useMutation(api.storyboards.calendar.queuePost);
  const update = useMutation(api.storyboards.calendar.updatePost);
  const remove = useMutation(api.storyboards.calendar.removePost);
  const [title, setTitle] = useState(post.title);

  async function saveTitle() {
    if (title.trim() === post.title) return;
    const saved = await attempt(
      () => update({ postId: post._id, title }),
      "The title could not be saved.",
    );
    if (!saved) setTitle(post.title);
  }

  return (
    <div className="flex flex-col gap-4">
      <Field id="detail-title" label="Title">
        <Input
          id="detail-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={() => void saveTitle()}
          onKeyDown={(event) => {
            if (event.key === "Enter") void saveTitle();
          }}
        />
      </Field>
      <Field id="detail-platform" label="Where">
        <PlatformSelect
          id="detail-platform"
          value={post.platform}
          onChange={(platform) =>
            void attempt(() => update({ postId: post._id, platform }), "It could not be moved.")
          }
        />
      </Field>
      <Field
        id="detail-when"
        label="When"
        hint={
          post.queued
            ? "Queued for the next free slot."
            : post.at === null
              ? "Not scheduled yet."
              : undefined
        }
      >
        <DateTimePicker
          id="detail-when"
          label="When"
          value={post.at === null ? "" : toInputValue(post.at)}
          onChange={(value) => {
            const at = fromInputValue(value);
            if (at !== null)
              void attempt(() => move({ postId: post._id, at }), "It could not be moved.");
          }}
        />
      </Field>
      {post.file && (
        <p className="text-sm">
          <Link href={`/library/${post.file._id}`} className="underline underline-offset-4">
            {post.file.shortId} · {post.file.title}
          </Link>
        </p>
      )}
      {post.client && <p className="text-muted-foreground text-sm">For {post.client.name}</p>}
      <div className="flex flex-col gap-1.5">
        <Segmented
          aria-label="Status"
          value={post.status}
          onValueChange={(status) =>
            void attempt(() => update({ postId: post._id, status }), "It could not be marked.")
          }
          options={POST_STATUSES}
        />
        <p className="text-muted-foreground text-xs">
          {post.status === "posted" && post.postedAt !== null
            ? `Marked posted ${dayAndTime(post.postedAt)}.`
            : "Post it yourself, then mark it posted."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {!post.queued && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              void attempt(async () => {
                const { placed } = await queue({ postId: post._id });
                toast.info(
                  placed ? "It took the next free slot." : "Queued. No free slot fits it yet.",
                );
              }, "It could not be queued.")
            }
          >
            <ListOrdered />
            Add To Queue
          </Button>
        )}
        {post.at !== null && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              void attempt(() => move({ postId: post._id, at: null }), "It could not be moved.")
            }
          >
            Take Off Calendar
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="text-destructive"
          onClick={() =>
            void attempt(async () => {
              await remove({ postId: post._id });
              onClose();
            }, "It could not be removed.")
          }
        >
          <Trash2 />
          Remove
        </Button>
      </div>
    </div>
  );
}

export function DueDetails({ due }: { due: Due }) {
  const setDue = useMutation(api.storyboards.calendar.setDue).withOptimisticUpdate(setDueLocally);
  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-center gap-2 text-sm">
        <StatusIcon status={due.status as DeliverableStatus} />
        {statusLabel(due.status as DeliverableStatus)}
      </p>
      <p className="text-sm">
        <Link href={`/projects/${due.project._id}`} className="underline underline-offset-4">
          {due.project.name}
        </Link>
      </p>
      <Field id="due-day" label="Due">
        <DatePicker
          id="due-day"
          value={due.dueAt === null ? undefined : new Date(due.dueAt)}
          onChange={(day) => {
            if (!day) return;
            const dueAt = new Date(
              day.getFullYear(),
              day.getMonth(),
              day.getDate(),
              DUE_HOUR,
            ).getTime();
            void attempt(
              () => setDue({ deliverableId: due._id, dueAt }),
              "The due date could not be saved.",
            );
          }}
        />
      </Field>
      {due.dueAt !== null && (
        <Button
          size="sm"
          variant="outline"
          className="self-start"
          onClick={() =>
            void attempt(
              () => setDue({ deliverableId: due._id, dueAt: null }),
              "It could not be cleared.",
            )
          }
        >
          Clear Due Date
        </Button>
      )}
    </div>
  );
}
