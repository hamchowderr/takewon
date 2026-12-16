import { afterEach, describe, expect, it, vi } from "vitest";
import { sendEmail, trialTipEmail, welcomeEmail, licenceKeyEmail, withUnsubscribe } from "../src";
import { branding, answer } from "./email-helpers";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("what every good email has", () => {
  const links = {
    homeUrl: "https://d/",
    uploadsUrl: "https://d/uploads",
    readyMadeUrl: "https://d/automations/new",
    brandUrl: "https://d/brand",
  };

  it("sends replies to the support inbox and says so in the footer", () => {
    const email = welcomeEmail(
      { teamName: "Salt House", trialDays: 3, ...links },
      { appName: "takewon", supportEmail: "support@takewon.com" },
    );
    expect(email.replyTo).toBe("support@takewon.com");
    expect(email.text).toContain("Questions? Reply to this email or write to support@takewon.com.");
    expect(email.html).toContain('href="mailto:support@takewon.com"');
    // It survives the unsubscribe link being added.
    expect(withUnsubscribe(email, "https://d/u").replyTo).toBe("support@takewon.com");
    const without = welcomeEmail({ teamName: "Salt House", trialDays: 3, ...links }, branding);
    expect(without.replyTo).toBeUndefined();
    expect(without.text).not.toContain("Questions?");
  });

  it("signs the welcome from the founder, only in takewon's own emails", () => {
    const ours = welcomeEmail({ teamName: "Salt House", trialDays: 3, ...links }, branding);
    expect(ours.text).toContain("just reply: it comes to me.");
    expect(ours.text).toContain("Chowderr\nFounder, takewon");
    expect(ours.html).toContain("Founder, takewon");
    const theirs = welcomeEmail(
      { teamName: "Salt House", trialDays: 3, ...links },
      { appName: "Studio Desk" },
    );
    expect(theirs.text).not.toContain("Chowderr");
  });

  it("shows moving previews of the person's own clips, each with alt text, linked to the run", () => {
    const email = trialTipEmail(
      {
        tip: "clips_ready",
        teamName: "Salt House",
        uploadsUrl: "https://d/library",
        readyMadeUrl: "https://d/automations/new",
        runUrl: "https://d/runs/r1",
        previews: [
          "https://f/1.gif",
          "https://f/2.gif?a=1&b=2",
          "https://f/3.gif",
          "https://f/4.gif",
        ],
        buyUrl: null,
        homeUrl: "https://d/",
        settingsUrl: "https://d/settings/notifications",
      },
      branding,
    );
    const images = email.html.match(/<img [^>]*>/g) ?? [];
    expect(images).toHaveLength(3);
    expect(images[0]).toContain('src="https://f/1.gif"');
    expect(images[0]).toContain('alt="Preview of clip 1"');
    expect(images[0]).toContain('width="150"');
    expect(images[1]).toContain('src="https://f/2.gif?a=1&amp;b=2"');
    expect(email.html).toContain('<a href="https://d/runs/r1" style="text-decoration:none;"><img');
    // No previews: no pictures.
    const plain = trialTipEmail(
      {
        tip: "clips_ready",
        teamName: "Salt House",
        uploadsUrl: "https://d/library",
        readyMadeUrl: "https://d/automations/new",
        buyUrl: null,
        homeUrl: "https://d/",
        settingsUrl: "https://d/settings/notifications",
      },
      branding,
    );
    expect(plain.html).not.toContain("<img");
  });

  it("hands the reply-to to toSend", async () => {
    const { calls } = answer(200, { message_id: "m1" });
    await sendEmail(
      "tsend_key",
      { email: "no-reply@takewon.com", name: "takewon" },
      {
        to: "maya@example.test",
        subject: "Hi",
        text: "Hi",
        html: "<p>Hi</p>",
        replyTo: "support@takewon.com",
      },
    );
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.reply_to).toEqual({ email: "support@takewon.com" });
  });
});

describe("licence key email", () => {
  const KEY = "TKW1.eyJ2IjoxfQ.c2lnbmF0dXJl";

  it("sends a Business key with an Activate button back to the copy, as n8n's key email", () => {
    const mail = licenceKeyEmail(
      {
        name: "Rosa Diaz",
        edition: "paid",
        key: KEY,
        copyUrl: "https://clips.saltwater.test/",
        updatesUntil: Date.UTC(2027, 11, 6, 12) / 1000,
      },
      { appName: "takewon", supportEmail: "support@takewon.com" },
    );
    expect(mail.subject).toBe("Your takewon Business licence key");
    const activate = `https://clips.saltwater.test/settings/plan?key=${encodeURIComponent(KEY)}`;
    expect(mail.text).toContain(`Activate Licence Key: ${activate}`);
    expect(mail.html).toContain(">Activate Licence Key</a>");
    expect(mail.text).toContain(KEY);
    expect(mail.html).toMatch(/font-family:ui-monospace[^>]*>TKW1\.eyJ2IjoxfQ\.c2lnbmF0dXJl</);
    expect(mail.text).toContain("Settings, Plan & Usage");
    expect(mail.text).toContain("TAKEWON_LICENSE_KEY");
    expect(mail.text).toContain("Updates until December 6, 2027.");
    expect(mail.text).toContain("Hi Rosa, thank you for buying takewon Business.");
  });

  it("without the copy's address, says where to paste the key and has no button", () => {
    const mail = licenceKeyEmail({ edition: "registered", key: KEY }, { appName: "takewon" });
    expect(mail.subject).toBe("Your free takewon licence key");
    expect(mail.text).toContain("Automation Folders and Run History Search");
    expect(mail.text).toContain("press Enter Licence Key and paste the key below");
    expect(mail.text).not.toContain("Activate Licence Key");
    expect(mail.text).not.toContain("Updates until");
  });
});
