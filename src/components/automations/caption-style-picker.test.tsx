import { BUILT_IN_BY_SHAPE, BUILT_IN_STYLES, NO_CAPTION_SETUP } from "@takewon/automation-core";
import { screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { renderInApp } from "@/test/render";

import { CaptionStylePicker, type TeamCaptions } from "./caption-style-picker";

const node = { id: "n1", kind: "step", stepId: "video-caption", input: {} } as never;

function captions(over: Partial<TeamCaptions> = {}): TeamCaptions {
  return {
    setup: NO_CAPTION_SETUP,
    builtIn: BUILT_IN_STYLES,
    builtInByShape: BUILT_IN_BY_SHAPE,
    from: { kind: "team" },
    ...over,
  };
}

describe("the caption step's look", () => {
  test("says the team's look for each shape and links to where it is set", () => {
    renderInApp(<CaptionStylePicker node={node} captions={captions()} onChange={vi.fn()} />);
    expect(screen.getByText(/Vertical: Bold highlight · Wide: Clean/)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "your team's caption look" }).getAttribute("href"),
    ).toBe("/brand/team");
  });

  test("on an automation for a client, shows the client's look from its brand kit", () => {
    const client = captions({
      setup: {
        ...NO_CAPTION_SETUP,
        styles: [{ name: "Downbeat", look: { style: "word_by_word" } }],
        byShape: { vertical: "Downbeat", wide: "Clean", square: "Downbeat" },
      },
      from: { kind: "client", name: "Brightline Coaching", clientId: "k1" },
    });
    renderInApp(<CaptionStylePicker node={node} captions={client} onChange={vi.fn()} />);
    expect(screen.getByText(/Vertical: Downbeat/)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Brightline Coaching's brand kit" }).getAttribute("href"),
    ).toBe("/brand/clients/k1");
  });
});
