import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, test } from "vitest";

import { answerQuery } from "@/test/convex";
import { pick, renderInApp, TEAM } from "@/test/render";

import { fileTypesLine, OnThisUpload } from "./on-this-upload";

const seen: { skipped: Id<"automations">[]; asMe: boolean } = { skipped: [], asMe: false };
function Host() {
  const [skipped, setSkipped] = useState<Id<"automations">[]>([]);
  const [asMe, setAsMe] = useState(false);
  return (
    <OnThisUpload
      organizationId={TEAM.id}
      skipped={skipped}
      onSkippedChange={(next) => {
        seen.skipped = next;
        setSkipped(next);
      }}
      asMe={asMe}
      onAsMeChange={(next) => {
        seen.asMe = next;
        setAsMe(next);
      }}
    />
  );
}

const picker = (canUseMine: boolean) =>
  answerQuery(api.style.brandKits.picker, { canUseMine, you: "u1", people: [] });

describe("On this upload", () => {
  test("names the kinds of file in words", () => {
    expect(fileTypesLine(["any"])).toBe("any file");
    expect(fileTypesLine(["video", "audio"])).toBe("videos and audio");
  });

  test("says what every upload gets, and lets one automation sit out", () => {
    answerQuery(api.automations.automations.runOnUpload, [
      { _id: "a1", name: "Podcast clips", fileTypes: ["video"] },
      { _id: "a2", name: "Captions", fileTypes: ["any"] },
    ]);
    renderInApp(<Host />);
    expect(
      screen.getByText(/Every upload gets its transcript, SRT and storyboard draft/),
    ).toBeTruthy();
    const clips = screen.getByRole("checkbox", { name: /Podcast clips/ });
    expect(clips.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(clips);
    expect(seen.skipped).toEqual(["a1"]);
    expect(clips.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(clips);
    expect(seen.skipped).toEqual([]);
    expect(screen.getByRole("link", { name: "Change Podcast clips" }).getAttribute("href")).toBe(
      "/automations/a1",
    );
  });

  test("says nothing runs by itself when none is set to", () => {
    answerQuery(api.automations.automations.runOnUpload, []);
    renderInApp(<Host />);
    expect(screen.getByText(/No automation runs on uploads by itself/)).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  test("Brand: Me sends the next files in your own kit", async () => {
    const user = userEvent.setup();
    answerQuery(api.automations.automations.runOnUpload, [
      { _id: "a1", name: "Podcast clips", fileTypes: ["video"] },
    ]);
    picker(true);
    renderInApp(<Host />);
    const brand = screen.getByLabelText("Brand kit for these files");
    expect(brand).toHaveTextContent("Team kit");
    await pick(user, brand, "Me, in my brand kit");
    expect(seen.asMe).toBe(true);
    expect(brand).toHaveTextContent("Me, in my brand kit");
  });

  test("a team of one, with only the team's kit, gets no brand choice", () => {
    answerQuery(api.automations.automations.runOnUpload, [
      { _id: "a1", name: "Podcast clips", fileTypes: ["video"] },
    ]);
    picker(false);
    renderInApp(<Host />);
    expect(screen.queryByLabelText("Brand kit for these files")).toBeNull();
  });
});
