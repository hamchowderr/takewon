import { type Branding, compose, MOTTO } from "./messages";
import { oneLine } from "./text";
import { FOUNDER } from "./messages-work";

/**
 * Sent once, when someone makes their first team. Points at the three things that get a
 * first video through, and says how long the free trial runs when there is one.
 */
export function welcomeEmail(
  args: {
    name?: string;
    teamName: string;
    /** Whole days of free trial, or null when the team has none. */
    trialDays: number | null;
    /** They signed up for the beta on the website: the welcome says it's a beta. */
    beta?: boolean;
    homeUrl: string;
    uploadsUrl: string;
    readyMadeUrl: string;
    brandUrl: string;
  },
  branding: Branding,
) {
  const app = branding.appName;
  const team = oneLine(args.teamName, 60);
  const trial = args.beta
    ? ` You're one of the first people testing ${app}, so some things will change, and what you tell me decides what comes next.`
    : args.trialDays === null
      ? ""
      : ` Your free trial runs for ${args.trialDays} ${args.trialDays === 1 ? "day" : "days"}, and no card is needed.`;
  return compose(
    `Welcome to ${app}`,
    {
      heading: args.name ? `Welcome to ${app}, ${oneLine(args.name, 40)}` : `Welcome to ${app}`,
      paragraphs: [`Your team ${team} is ready.${trial}`, "Three things get your first video out:"],
      items: [
        {
          title: "Upload a video",
          detail: "It is transcribed as soon as it lands, ready for clips and captions.",
          url: args.uploadsUrl,
        },
        {
          title: "Start from a ready-made automation",
          detail: "Pick one, switch it on, and it runs by itself on every new video.",
          url: args.readyMadeUrl,
        },
        {
          title: "Set your brand once",
          detail: "Your logo, colour, intro and outro go on what it makes.",
          url: args.brandUrl,
        },
      ],
      button: { label: `Open ${app}`, url: args.homeUrl },
      signoff: {
        lines: [
          "I built takewon so your videos come out as clips ready to post, without an afternoon in an editor. If anything gets in your way, just reply: it comes to me.",
        ],
        ...FOUNDER,
      },
    },
    branding,
  );
}

/** Sent to a team's owner a day before its free trial ends. */
export function trialEndingEmail(
  args: { name?: string; teamName: string; buyUrl: string | null; homeUrl: string },
  branding: Branding,
) {
  const app = branding.appName;
  const team = oneLine(args.teamName, 60);
  return compose(
    `Your ${app} trial ends tomorrow`,
    {
      heading: "Your free trial ends tomorrow",
      paragraphs: [
        `${args.name ? `Hi ${oneLine(args.name, 60)}, t` : "T"}he free trial for ${team} ends in a day.`,
        `After that, everything you made is kept, but automations and the agent stop starting new work until you have ${app}.`,
      ],
      button: args.buyUrl
        ? { label: `Get ${app}`, url: args.buyUrl }
        : { label: `Open ${app}`, url: args.homeUrl },
      footnote: "You get this once, because you made this team.",
    },
    branding,
  );
}

/** Sent to a team's owner when its free trial has ended. */
export function trialEndedEmail(
  args: { name?: string; teamName: string; buyUrl: string | null; homeUrl: string },
  branding: Branding,
) {
  const app = branding.appName;
  const team = oneLine(args.teamName, 60);
  return compose(
    `Your ${app} trial has ended`,
    {
      heading: "Your free trial has ended",
      paragraphs: [
        `${args.name ? `Hi ${oneLine(args.name, 60)}, t` : "T"}he free trial for ${team} is over, so nothing new starts.`,
        `Everything you made is kept, and it all starts again once you have ${app}.`,
      ],
      button: args.buyUrl
        ? { label: `Get ${app}`, url: args.buyUrl }
        : { label: `Open ${app}`, url: args.homeUrl },
      footnote: "You get this once, because you made this team.",
    },
    branding,
  );
}

/** The steps of the trial's tips, sent only to someone who has not done the thing yet. */
export type TrialTip = "first_upload" | "clips_ready" | "every_upload" | "come_back";

const TIP_FOOTNOTE = "You get a few of these tips during your free trial.";

/**
 * A tip during the free trial (convex/team/trialTips.ts decides whether it goes): one next
 * step each, toward a first finished clip and then toward it running by itself.
 */
export function trialTipEmail(
  args: {
    tip: TrialTip;
    name?: string;
    teamName: string;
    uploadsUrl: string;
    readyMadeUrl: string;
    /** For clips_ready: the run whose files are ready. */
    runUrl?: string;
    /** For clips_ready: a moving preview of up to three of the clips. */
    previews?: string[];
    buyUrl: string | null;
    homeUrl: string;
    settingsUrl: string;
  },
  branding: Branding,
) {
  const app = branding.appName;
  const hi = args.name ? `Hi ${oneLine(args.name, 60)}, ` : "";
  const shared = {
    footnote: TIP_FOOTNOTE,
    reason: "You get these because you started a free trial.",
    settingsUrl: args.settingsUrl,
  };
  if (args.tip === "first_upload") {
    return compose(
      "Your first video is one click away",
      {
        heading: "Your first video is one click away",
        paragraphs: [
          `${hi}drop a video into ${app} and it is transcribed as soon as it lands.`,
          "From there, one ready-made automation turns it into captioned vertical clips.",
        ],
        button: { label: "Upload a video", url: args.uploadsUrl },
        ...shared,
      },
      branding,
    );
  }
  if (args.tip === "clips_ready") {
    return compose(
      "Your first clips are ready",
      {
        heading: "Your first clips are ready",
        paragraphs: [
          `${hi}your first run in ${oneLine(args.teamName, 60)} is done and its files are in Files.`,
          "Next, try another ready-made automation on the same video: captions in your brand, a thumbnail, or best moments.",
        ],
        pictures: (args.previews ?? []).map((src, index) => ({
          src,
          alt: `Preview of clip ${index + 1}`,
          url: args.runUrl ?? args.homeUrl,
        })),
        button: { label: "See your clips", url: args.runUrl ?? args.homeUrl },
        ...shared,
      },
      branding,
    );
  }
  if (args.tip === "every_upload") {
    return compose(
      "Let it run on every upload",
      {
        heading: "Let it run on every upload",
        paragraphs: [
          `${hi}switch on a ready-made automation and every new video gets the same treatment, with nobody pressing anything.`,
          "Pick one, switch it on, and drop in your next video.",
        ],
        button: { label: "Pick a ready-made automation", url: args.readyMadeUrl },
        ...shared,
      },
      branding,
    );
  }
  return compose(
    `Still want your content social media ready?`,
    {
      heading: MOTTO,
      paragraphs: [
        `${hi}your free trial of ${app} has ended, and everything you made in ${oneLine(args.teamName, 60)} is still there.`,
        `It all starts again once you have ${app}.`,
      ],
      button: args.buyUrl
        ? { label: `Get ${app}`, url: args.buyUrl }
        : { label: `Open ${app}`, url: args.homeUrl },
      ...shared,
    },
    branding,
  );
}

const firstName = (name: string | undefined) => oneLine(name ?? "", 60).split(" ")[0] ?? "";

/**
 * Sent when the operator invites someone who asked to join the beta on the website.
 * `metAt` is where they met, when the person said it was one of the operator's talks.
 */
export function betaInviteEmail(
  args: { name?: string; metAt?: string; signUpUrl: string },
  branding: Branding,
) {
  const app = branding.appName;
  const first = firstName(args.name);
  const met = args.metAt
    ? `it was good to meet you at ${oneLine(args.metAt, 80)}. Thanks`
    : "thanks";
  return compose(
    `You're in the ${app} beta`,
    {
      heading: `You're in the ${app} beta`,
      paragraphs: [
        `${first ? `Hi ${first}, ` : "Hi, "}${met} for signing up to test ${app}.`,
        `${app} turns your long videos into clips that are ready to post: cut, captioned and shaped for each platform. It's a beta, so some things will change, and what you tell me decides what I build next.`,
        "Make your account with this email address, then upload one video you would normally edit by hand.",
      ],
      button: { label: "Create your account", url: args.signUpUrl },
      signoff: { lines: ["Reply to this email any time. It comes straight to me."], ...FOUNDER },
      footnote: `You get this because you asked to join the ${app} beta.`,
    },
    branding,
  );
}

/**
 * The one check-in a beta tester gets a few days after making their account. It asks
 * different questions depending on whether a video has gone through yet.
 */
export function betaCheckInEmail(
  args: { name?: string; uploaded: boolean; uploadsUrl: string },
  branding: Branding,
) {
  const app = branding.appName;
  const first = firstName(args.name);
  const hi = first ? `Hi ${first}, ` : "";
  const paragraphs = args.uploaded
    ? [
        `${hi}you've had ${app} for a few days, and I'd love to hear how it went. Reply with a line or two for each, as short as you like:`,
        "1. What did you put through it, and did the clips come out the way you'd post them?",
        "2. What got in your way, or didn't make sense?",
        "3. What would make you use it every week?",
      ]
    : [
        `${hi}you made your ${app} account a few days ago, but no video has gone through yet. That's fine, and I'd love to know why. Reply with a line or two:`,
        '1. What stopped you from trying it? "Too busy" is a good answer.',
        "2. What would you want it to do with your first video?",
      ];
  return compose(
    args.uploaded ? `How is ${app} going?` : `Anything stopping you trying ${app}?`,
    {
      heading: args.uploaded ? "How is it going so far?" : "Anything in the way?",
      paragraphs,
      ...(args.uploaded ? {} : { button: { label: "Upload a video", url: args.uploadsUrl } }),
      signoff: { lines: ["Every reply comes to me, and I read them all."], ...FOUNDER },
      footnote: `You get this once, because you're testing the ${app} beta.`,
    },
    branding,
  );
}

/** Sent to a team's owner once the team has bought. */
export function thanksEmail(
  args: { name?: string; teamName: string; homeUrl: string },
  branding: Branding,
) {
  const app = branding.appName;
  return compose(
    `Thanks for getting ${app}`,
    {
      heading: `Thanks for getting ${app}`,
      paragraphs: [
        `${args.name ? `Hi ${oneLine(args.name, 60)}, ` : ""}${oneLine(args.teamName, 60)} is all set. Automations and the agent run again, with no trial limits.`,
        "Reply to this email if you need a hand with anything.",
      ],
      button: { label: `Open ${app}`, url: args.homeUrl },
      footnote: "You get this once, because your team bought.",
    },
    branding,
  );
}

/**
 * Adds one-click unsubscribe to an email people can opt out of: the List-Unsubscribe and
 * List-Unsubscribe-Post headers Gmail and Yahoo show as an Unsubscribe button (RFC 8058),
 * and a plain link in the footer. The link alone switches the email off, no sign-in.
 */
/**
 * A licence key, free or Business, as n8n sends its keys: the key, a button that opens the
 * copy's Plan & Usage page with the key in the address so it turns on with no pasting (when
 * the copy's address is known), and where to paste it otherwise.
 */
export function licenceKeyEmail(
  args: {
    name?: string;
    edition: "registered" | "paid";
    key: string;
    /** The copy's address, such as https://takewon.example.com, when it is known. */
    copyUrl?: string;
    /** When the key's updates end, Unix seconds; Business keys only. */
    updatesUntil?: number;
  },
  branding: Branding,
) {
  const app = branding.appName;
  const first = firstName(args.name);
  const hi = first ? `Hi ${first}, ` : "";
  const free = args.edition === "registered";
  const subject = free ? `Your free ${app} licence key` : `Your ${app} Business licence key`;
  const activate = args.copyUrl
    ? `${args.copyUrl.replace(/\/+$/, "")}/settings/plan?key=${encodeURIComponent(args.key)}`
    : null;
  const until =
    !free && args.updatesUntil !== undefined
      ? new Date(args.updatesUntil * 1000).toLocaleDateString("en-US", {
          month: "long",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        })
      : null;
  return compose(
    subject,
    {
      heading: subject,
      paragraphs: [
        free
          ? `${hi}here is your free licence key. It turns on Automation Folders and Run History Search in your copy of ${app}, for good.`
          : `${hi}thank you for buying ${app} Business. Here is your licence key. It turns on every Business feature in your copy of ${app}.`,
        activate
          ? "Press Activate Licence Key to turn it on, or paste the key yourself: in your copy, open Settings, Plan & Usage, then Enter Licence Key."
          : "To turn it on, open Settings, Plan & Usage in your copy, press Enter Licence Key and paste the key below.",
        `On a server, you can set TAKEWON_LICENSE_KEY to the key instead.`,
        ...(until
          ? [`Updates until ${until}. Every version released up to then keeps Business for good.`]
          : []),
      ],
      code: args.key,
      ...(activate ? { button: { label: "Activate Licence Key", url: activate } } : {}),
      footnote: "Keep this email: the key is yours to use again if you reinstall.",
    },
    branding,
  );
}
