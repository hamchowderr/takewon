import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Starts every scheduled automation that has come due.
crons.interval("start due automations", { minutes: 1 }, internal.automations.automations.tick, {});

// Looks in every watched folder for files that have arrived.
crons.interval("check watched folders", { minutes: 1 }, internal.library.watch.poll, {});

// Asks the toolkit about running jobs whose result is late, in case its webhook was lost.
crons.interval(
  "check on late toolkit jobs",
  { minutes: 1 },
  internal.automations.jobs.checkLate,
  {},
);
// Frees places in the toolkit queues held by jobs that ended or are gone, in case a job's
// own release was lost, so a team is never left waiting at its limit for nothing.
crons.interval(
  "free places of ended toolkit jobs",
  { minutes: 1 },
  internal.automations.jobs.freePlaces,
  {},
);
crons.interval(
  "stop jobs that waited too long",
  { minutes: 10 },
  internal.automations.jobs.ageOut,
  {},
);

// Reads how many workers the toolkit teams share has, which sets how many of their jobs
// it is sent at once.
crons.interval(
  "check the shared toolkit's workers",
  { minutes: 5 },
  internal.integrations.toolkitHealth.checkShared,
  {},
);

// Asks the agent server whether it answers, so a wrong or dead AGENT_URL is seen (and the
// operator emailed) before a run fails on it (convex/agent/agentHealth.ts).
crons.interval("check the agent server", { minutes: 5 }, internal.agent.agentHealth.check, {});

// Forgets chat upload pages a day after they ran out (convex/review/chatUploads.ts).
crons.interval("forget old chat upload links", { hours: 6 }, internal.review.chatUploads.sweep, {});

// Starts again the copying of a finished run's files into the team's folder when a backend
// restart cut it off (convex/automations/keepAgain.ts).
crons.interval(
  "keep files of cut-off runs",
  { minutes: 5 },
  internal.automations.keepAgain.sweep,
  {},
);

// Ends steps that stopped moving, so their runs finish and the team hears about them.
crons.interval("end stuck steps", { minutes: 15 }, internal.automations.stuck.endStuckSteps, {});

// Asks Google Meet for finished recordings of every account that brings them in.
crons.interval(
  "check Google Meet recordings",
  { minutes: 5 },
  internal.integrations.googleMeet.checkAll,
  {},
);

// Sends the daily summary email of each member who chose one, at their own hour.
crons.hourly(
  "send daily notification summaries",
  { minuteUTC: 0 },
  internal.team.notifications.bookDigests,
  {},
);

// Renews Microsoft's watches on connected OneDrives, and looks for Teams recordings a
// change notice missed.
crons.interval(
  "check Microsoft 365 recordings",
  { minutes: 15 },
  internal.integrations.microsoft.sweep,
  {},
);
crons.interval(
  "check watched Dropbox folders",
  { minutes: 15 },
  internal.integrations.dropbox.sweep,
  {},
);
crons.interval(
  "check watched Google Drive folders",
  { minutes: 5 },
  internal.integrations.googleDrive.sweep,
  {},
);
crons.interval(
  "check watched OneDrive folders",
  { minutes: 15 },
  internal.integrations.oneDriveWatch.sweep,
  {},
);

// Reads the licence service's refund list, for a copy that uses a licence key
// (convex/team/refundList.ts).
crons.daily(
  "check the licence refund list",
  { hourUTC: 10, minuteUTC: 15 },
  internal.team.refundList.check,
  {},
);

// Forgets webhook calls' Idempotency-Keys after a day.
crons.daily(
  "forget old webhook keys",
  { hourUTC: 9, minuteUTC: 45 },
  internal.automations.hooks.forgetOldCalls,
  {},
);

// Forgets saved Best Moments and Chapters answers more than 30 days old.
crons.daily(
  "forget old pick answers",
  { hourUTC: 9, minuteUTC: 30 },
  internal.library.moments.forgetOldAnswers,
  {},
);

// Tells each team a week before a creator's deal runs out (Creators).
crons.daily(
  "warn before creator usage rights end",
  { hourUTC: 15, minuteUTC: 0 },
  internal.style.creators.checkEnding,
  {},
);

// Takes away in-between files of runs that finished a week ago, one team at a time.
crons.daily(
  "clear in-between files",
  { hourUTC: 10, minuteUTC: 15 },
  internal.library.inBetweenFiles.daily,
  {},
);

export default crons;
