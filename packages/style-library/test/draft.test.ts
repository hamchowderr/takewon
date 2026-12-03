import { describe, expect, it } from "vitest";

import { checkDraft, type StyleDraft } from "../src/draft";
import { previewPlan } from "../src/preview";
import type { StyleEntry } from "../src/types";

const HTML =
  '<style>.tag{animation:in .4s ease-out both}@keyframes in{from{opacity:0}to{opacity:1}}</style><div class="tag">{{title}}</div>';

const draft = (over: Partial<StyleDraft> = {}): StyleDraft => ({
  kind: "piece",
  name: "Price Tag",
  summary: "A price on a small tag that fades in.",
  whenToUse: "When a price is said.",
  tags: ["Price", "price", "tag"],
  place: "bottom",
  block: { html: HTML, fields: [{ name: "title", kind: "text", default: "$49" }] },
  ...over,
});

describe("a drafted effect", () => {
  it("is kept as a block piece the toolkit draws, with tidy tags", () => {
    const checked = checkDraft(draft({ seconds: 2.5, sound: "pop" }));
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(checked.draft).toMatchObject({
      name: "Price Tag",
      whenNotTo: "",
      tags: ["price", "tag"],
      body: {
        toolkit: { type: "block" },
        place: "bottom",
        seconds: 2.5,
        sound: "pop",
        block: { html: HTML, name: "Price Tag", seconds: 2.5, sound: "pop" },
      },
    });
  });

  it("can be previewed like any block", () => {
    const checked = checkDraft(draft());
    if (!checked.ok) throw new Error(checked.reason);
    const entry: StyleEntry = {
      id: "saved:x",
      ...checked.draft,
      owner: { level: "team", organizationId: "org" },
      preview: null,
      status: "draft",
      version: 1,
      body: checked.draft.body as unknown as Record<string, unknown>,
    };
    expect(previewPlan(entry, "https://cut.example").ok).toBe(true);
  });

  it("refuses scripts, anything fetched, and fill-ins with no field", () => {
    const refused = (html: string) => checkDraft(draft({ block: { html, fields: [] } }));
    expect(refused(`${HTML}<script>alert(1)</script>`)).toMatchObject({
      ok: false,
      reason: expect.stringContaining("no scripts"),
    });
    expect(refused('<style>.a{}</style><img src="x" onerror="go()">')).toMatchObject({ ok: false });
    expect(
      refused("<style>.a{background:url(https://evil.example/a.png)}</style><div></div>"),
    ).toMatchObject({ ok: false, reason: expect.stringContaining("cannot fetch") });
    expect(refused(HTML)).toMatchObject({
      ok: false,
      reason: expect.stringContaining("title"),
    });
    expect(refused("<div>No style</div>")).toMatchObject({ ok: false });
  });

  it("allows the SVG namespace, which fetches nothing", () => {
    const svg = '<style>.a{}</style><svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>';
    expect(checkDraft(draft({ block: { html: svg, fields: [] } })).ok).toBe(true);
  });

  it("needs a name, what it does and when to use it, and a kind it can draft", () => {
    expect(checkDraft(draft({ name: " " })).ok).toBe(false);
    expect(checkDraft(draft({ summary: "" })).ok).toBe(false);
    expect(checkDraft(draft({ whenToUse: "" })).ok).toBe(false);
    expect(checkDraft(draft({ kind: "kit" as never })).ok).toBe(false);
    expect(checkDraft(draft({ block: { html: HTML, fields: [{ name: "Bad Name" }] } })).ok).toBe(
      false,
    );
  });
});
