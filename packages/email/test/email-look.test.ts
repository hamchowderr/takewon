import { describe, expect, it } from "vitest";
import {
  digestEmail,
  runFailedEmail,
  trialEndedEmail,
  trialEndingEmail,
  trialTipEmail,
  thanksEmail,
  welcomeEmail,
  betaInviteEmail,
  betaCheckInEmail,
  withUnsubscribe,
  testEmail,
} from "../src";
import { branding } from "./email-helpers";

describe("the look", () => {
  it("carries takewon's mark, motto and maker, and a link to change notifications", () => {
    const failed = runFailedEmail(
      {
        automationName: "Clips",
        message: "No reply.",
        retries: 0,
        runUrl: "https://d/runs/1",
        settingsUrl: "https://d/settings/notifications",
      },
      { appName: "takewon" },
    );
    expect(failed.html).toContain("Your content, social media ready.");
    expect(failed.html).toContain(
      "Made by Otaku Solutions, 10521 West Zamora Ave, Los Angeles, CA 90002.",
    );
    expect(failed.text).toContain("10521 West Zamora Ave, Los Angeles, CA 90002");
    expect(failed.html).toContain('href="https://d/settings/notifications"');
    expect(failed.html).toContain("Change your notification settings");
    expect(failed.text).toContain("Notification settings: https://d/settings/notifications");
  });

  it("keeps another name's emails plain", () => {
    const own = testEmail({}, { appName: "Acme Clips" });
    expect(own.html).toContain("Sent by Acme Clips.");
    expect(own.html).not.toContain("Otaku Solutions");
    expect(own.html).not.toContain("social media ready");
  });

  it("links each line of a daily summary", () => {
    const digest = digestEmail(
      {
        items: [{ title: "Clips failed", detail: "No reply", url: "https://d/runs/1" }],
        settingsUrl: "https://d/settings/notifications",
      },
      branding,
    );
    expect(digest.html).toContain('<a href="https://d/runs/1"');
    expect(digest.html).toContain(">Clips failed</a>");
  });
});

describe("first days", () => {
  const links = {
    homeUrl: "https://d/",
    uploadsUrl: "https://d/uploads",
    readyMadeUrl: "https://d/automations/new",
    brandUrl: "https://d/brand",
  };

  it("welcomes someone with three first steps and the trial's length", () => {
    const welcome = welcomeEmail(
      { name: "Maya", teamName: "Salt <House>", trialDays: 3, ...links },
      { appName: "takewon" },
    );
    expect(welcome.subject).toBe("Welcome to takewon");
    expect(welcome.text).toContain("Your team Salt <House> is ready.");
    expect(welcome.text).toContain("free trial runs for 3 days, and no card is needed");
    expect(welcome.html).toContain("Salt &lt;House&gt;");
    for (const url of Object.values(links)) expect(welcome.text).toContain(url);
    const noTrial = welcomeEmail({ teamName: "Salt House", trialDays: null, ...links }, branding);
    expect(noTrial.text).not.toContain("trial");
  });

  it("tells a beta tester it's a beta instead of a trial", () => {
    const beta = welcomeEmail(
      { teamName: "Salt House", trialDays: 3, beta: true, ...links },
      { appName: "takewon" },
    );
    expect(beta.text).toContain("You're one of the first people testing takewon");
    expect(beta.text).not.toContain("trial");
  });

  it("invites a beta tester, naming where they met when it was an event", () => {
    const invite = betaInviteEmail(
      { name: "Ana Lopez", metAt: "The KINN", signUpUrl: "https://app/sign-up" },
      { appName: "takewon", supportEmail: "support@takewon.com" },
    );
    expect(invite.subject).toBe("You're in the takewon beta");
    expect(invite.text).toContain(
      "Hi Ana, it was good to meet you at The KINN. Thanks for signing up",
    );
    expect(invite.text).toContain("https://app/sign-up");
    expect(invite.text).toContain("Chowderr");
    expect(invite.replyTo).toBe("support@takewon.com");
    const plain = betaInviteEmail({ signUpUrl: "https://app/sign-up" }, { appName: "takewon" });
    expect(plain.text).toContain("Hi, thanks for signing up");
    expect(plain.text).not.toContain("good to meet you");
  });

  it("checks in once, with questions that fit whether a video went through", () => {
    const used = betaCheckInEmail(
      { name: "Ana", uploaded: true, uploadsUrl: "https://app/library" },
      { appName: "takewon" },
    );
    expect(used.subject).toBe("How is takewon going?");
    expect(used.text).toContain("What would make you use it every week?");
    expect(used.text).not.toContain("https://app/library");
    const idle = betaCheckInEmail(
      { name: "Ana", uploaded: false, uploadsUrl: "https://app/library" },
      { appName: "takewon" },
    );
    expect(idle.subject).toBe("Anything stopping you trying takewon?");
    expect(idle.text).toContain("What stopped you from trying it?");
    expect(idle.text).toContain("https://app/library");
  });

  it("warns a day before a trial ends, then says it has, pointing at where to buy", () => {
    const ending = trialEndingEmail(
      { teamName: "Salt House", buyUrl: "https://takewon.com/pricing", homeUrl: "https://d/" },
      { appName: "takewon" },
    );
    expect(ending.subject).toBe("Your takewon trial ends tomorrow");
    expect(ending.text).toContain("Get takewon: https://takewon.com/pricing");
    const ended = trialEndedEmail(
      { name: "Maya", teamName: "Salt House", buyUrl: null, homeUrl: "https://d/" },
      { appName: "takewon" },
    );
    expect(ended.subject).toBe("Your takewon trial has ended");
    expect(ended.text).toContain("Everything you made is kept");
    expect(ended.text).toContain("Open takewon: https://d/");
  });
});

describe("unsubscribe", () => {
  it("adds the one-click headers, a footer link and a text line", () => {
    const failed = runFailedEmail(
      {
        automationName: "Clips",
        message: "No reply.",
        retries: 0,
        runUrl: "https://d/runs/1",
        settingsUrl: "https://d/settings/notifications",
      },
      branding,
    );
    const url = "https://api.example/email/unsubscribe?token=a.b";
    const out = withUnsubscribe(failed, url);
    expect(out.headers).toEqual({
      "List-Unsubscribe": `<${url}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
    expect(out.html).toContain(">Unsubscribe</a>");
    expect(out.html).not.toContain("<!--unsubscribe-->");
    expect(out.text).toContain(`Unsubscribe: ${url}`);
  });
});

describe("trial tips", () => {
  const base = {
    teamName: "Salt House",
    uploadsUrl: "https://d/library",
    readyMadeUrl: "https://d/automations/new",
    buyUrl: "https://takewon.com/pricing",
    homeUrl: "https://d/",
    settingsUrl: "https://d/settings/notifications",
  };

  it("each tip gives one next step, says why it came, and where to stop it", () => {
    const first = trialTipEmail({ ...base, tip: "first_upload", name: "Maya" }, branding);
    expect(first.subject).toBe("Your first video is one click away");
    expect(first.text).toContain("Upload a video: https://d/library");
    expect(first.text).toContain("You get these because you started a free trial.");
    expect(first.text).toContain("Notification settings: https://d/settings/notifications");

    const clips = trialTipEmail(
      { ...base, tip: "clips_ready", runUrl: "https://d/runs/7" },
      branding,
    );
    expect(clips.subject).toBe("Your first clips are ready");
    expect(clips.text).toContain("See your clips: https://d/runs/7");

    const every = trialTipEmail({ ...base, tip: "every_upload" }, branding);
    expect(every.text).toContain("Pick a ready-made automation: https://d/automations/new");

    const back = trialTipEmail({ ...base, tip: "come_back" }, branding);
    expect(back.subject).toBe("Still want your content social media ready?");
    expect(back.text).toContain("Your content, social media ready.");
    expect(back.text).toContain("Get takewon: https://takewon.com/pricing");
  });

  it("the thanks has no buy button and names the team", () => {
    const thanks = thanksEmail(
      { name: "Maya", teamName: "Salt House", homeUrl: "https://d/" },
      branding,
    );
    expect(thanks.subject).toBe("Thanks for getting takewon");
    expect(thanks.text).toContain("Salt House is all set.");
    expect(thanks.text).toContain("Open takewon: https://d/");
  });
});
