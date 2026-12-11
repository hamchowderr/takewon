import type { Id } from "@convex/_generated/dataModel";
import { act, render, renderHook, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { type Item, NothingFiltered, useLibraryFilters } from "./library-filters";

function item(id: string, extra: Partial<Item> = {}): Item {
  return {
    _id: id as Id<"libraryItems">,
    _creationTime: 0,
    shortId: id.toUpperCase(),
    kind: "video",
    source: "upload",
    title: id,
    tags: [],
    rating: null,
    duration: null,
    automationName: null,
    parent: null,
    client: null,
    made: 0,
    searchable: "no",
    from: null,
    inReview: false,
    ...extra,
  };
}

const ACME = { _id: "c1" as Id<"clients">, name: "Acme" };
const LIBRARY = {
  items: [
    item("v1", { tags: ["promo"] }),
    item("v2", { client: ACME }),
    item("a1", { kind: "audio", inReview: true }),
    item("c1", { source: "automation", client: ACME, tags: ["promo"] }),
  ],
  tags: ["promo"],
  clients: [ACME],
};

describe("the library filters", () => {
  test("narrow the files by kind, tag, client and review together", () => {
    const { result } = renderHook(() => useLibraryFilters(LIBRARY));
    expect(result.current.items).toHaveLength(4);
    act(() => result.current.setShown("videos"));
    expect(result.current.items.map((one) => one.shortId)).toEqual(["V1", "V2"]);
    act(() => result.current.setTag("promo"));
    expect(result.current.items.map((one) => one.shortId)).toEqual(["V1"]);
    act(() => result.current.setClient("c1"));
    expect(result.current.items).toHaveLength(0);
    expect(result.current.chosenClient).toBe("Acme");
    act(() => {
      result.current.setShown("all");
      result.current.setTag(null);
      result.current.setClient("team");
      result.current.setReviewOnly(true);
    });
    expect(result.current.items.map((one) => one.shortId)).toEqual(["A1"]);
    expect(result.current.chosenClient).toBe("Your team");
  });

  test("say which filters left nothing", () => {
    const { result } = renderHook(() => useLibraryFilters(LIBRARY));
    act(() => {
      result.current.setTag("promo");
      result.current.setClient("team");
    });
    render(<NothingFiltered filters={result.current} />);
    expect(screen.getByText("No files of this kind tagged promo for your team.")).toBeTruthy();
  });
});
