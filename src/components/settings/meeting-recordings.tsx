"use client";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/catalog";

/** When a meeting took place; the year only when it is not this year. */
export function when(at: number) {
  const thisYear = new Date(at).getFullYear() === new Date().getFullYear();
  return new Date(at).toLocaleString(undefined, {
    ...(thisYear ? {} : { year: "numeric" as const }),
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const STATUS_TEXT = {
  importing: "Coming In",
  done: "In the Library",
  failed: "Did Not Come In",
  duplicate: "Already in the Library",
} as const;

type MeetingImport = {
  _id: string;
  topic: string;
  startTime: number;
  status: keyof typeof STATUS_TEXT;
  error: string | null;
};

/** The meeting recordings brought in from a service, and how each went. */
export function BroughtInMeetings({
  service,
  imports,
}: {
  service: string;
  imports: MeetingImport[];
}) {
  if (imports.length === 0) return null;
  return (
    <section className="flex flex-col gap-3" aria-label={`Brought in from ${service}`}>
      <p className="text-sm font-medium">Brought in from {service}</p>
      <ul className="flex flex-col gap-2 text-sm">
        {imports.map((one) => (
          <li key={one._id} className="flex flex-col gap-0.5">
            <span className="flex items-center justify-between gap-3">
              <span className="min-w-0">
                <span className="font-medium">{one.topic}</span>
                <span className="text-muted-foreground"> · {when(one.startTime)}</span>
              </span>
              <span
                className={
                  one.status === "failed"
                    ? "text-destructive shrink-0"
                    : "text-muted-foreground shrink-0"
                }
              >
                {one.status === "done" ? (
                  <Link href="/library" className="underline-offset-4 hover:underline">
                    {STATUS_TEXT.done}
                  </Link>
                ) : (
                  STATUS_TEXT[one.status]
                )}
              </span>
            </span>
            {one.status === "failed" && one.error && (
              <span className="text-muted-foreground">{one.error}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

type PastMeeting = {
  /** Unique among the list; the busy key is `bring-<key>`. */
  key: string;
  topic: string;
  /** Said before the time, such as " · Shared with you". */
  note?: string;
  startTime: number;
  minutes: number | null;
  size: number;
  brought: boolean;
};

/** The last 30 days of recordings on demand, each with a button to bring it in. */
export function PastRecordings({
  asking,
  empty,
  meetings,
  busy,
  onList,
  onBring,
}: {
  /** The button's label while the service is asked, such as "Asking Zoom". */
  asking: string;
  empty: string;
  meetings: PastMeeting[] | null;
  busy: string | null;
  onList: () => void;
  onBring: (meeting: PastMeeting) => void;
}) {
  return (
    <section className="flex flex-col gap-3" aria-label="Past Recordings">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium">Past Recordings</p>
        <Button size="sm" variant="outline" disabled={busy !== null} onClick={onList}>
          {busy === "past" ? asking : meetings ? "Look Again" : "Show the Last 30 Days"}
        </Button>
      </div>
      {meetings !== null &&
        (meetings.length === 0 ? (
          <p className="text-muted-foreground text-sm">{empty}</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {meetings.map((meeting) => (
              <li key={meeting.key} className="flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="font-medium">{meeting.topic}</span>
                  <span className="text-muted-foreground">
                    {meeting.note ?? ""} · {when(meeting.startTime)}
                    {meeting.minutes ? ` · ${meeting.minutes} min` : ""}
                    {meeting.size ? ` · ${formatBytes(meeting.size)}` : ""}
                  </span>
                </span>
                {meeting.brought ? (
                  <span className="text-muted-foreground shrink-0">Brought in</span>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="shrink-0"
                    disabled={busy !== null}
                    onClick={() => onBring(meeting)}
                  >
                    {busy === `bring-${meeting.key}` ? "Starting" : "Bring in"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}
