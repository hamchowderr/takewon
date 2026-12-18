import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { actionOf, answerQuery, mutationOf, pushed, toastSuccess } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { CarouselView } from "./carousel-view";

const ITEM = "slide2" as Id<"libraryItems">;
const part = (id: string, shortId: string, title: string) => ({
  _id: id,
  shortId,
  title,
  kind: "image",
});
const CAROUSEL = {
  jobId: "job1",
  page: 2,
  slides: [
    part("slide1", "I1", "Episode 4 carousel slide 1"),
    part("slide2", "I2", "Episode 4 carousel slide 2"),
    part("slide3", "I3", "Episode 4 carousel slide 3"),
  ],
  pdf: { ...part("pdf", "F1", "Episode 4 carousel"), kind: "other" },
  zip: { ...part("zip", "F2", "Episode 4 carousel slides"), kind: "other" },
  text: "Hook: Charge more\n\nNever quote on the first call\n\nCTA: Follow",
  layout: "headline",
  size: "4:5",
};

beforeEach(() => {
  // Embla reads these; jsdom has neither.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  actionOf(api.library.library.previewLinks).mockImplementation(
    async ({ itemIds }: { itemIds: string[] }) =>
      itemIds.map((itemId) => ({ itemId, url: `https://files.example/${itemId}` })),
  );
});

describe("a carousel on its file page", () => {
  test("shows every slide as posted, with the PDF and zip to download", async () => {
    answerQuery(api.style.carousels.forItem, CAROUSEL);
    renderInApp(<CarouselView itemId={ITEM} organizationId="team_1" />);
    const slides = await screen.findAllByTestId("carousel-slide");
    expect(slides.map((slide) => slide.getAttribute("alt"))).toEqual([
      "Slide 1 of 3",
      "Slide 2 of 3",
      "Slide 3 of 3",
    ]);
    expect(slides[0]).toHaveClass("aspect-[4/5]");
    expect(actionOf(api.library.library.previewLinks)).toHaveBeenCalledWith({
      organizationId: "team_1",
      itemIds: ["slide1", "slide2", "slide3", "pdf", "zip"],
    });
    expect(screen.getAllByRole("tab", { name: /Slide \d/ })).toHaveLength(3);
    await waitFor(() =>
      expect(screen.getByRole("link", { name: "Download All Slides" })).toHaveAttribute(
        "href",
        "https://files.example/zip",
      ),
    );
    expect(screen.getByRole("link", { name: "Download PDF" })).toHaveAttribute(
      "href",
      "https://files.example/pdf",
    );
  });

  test("Edit Slides draws it again with the words and look changed, then opens the new one", async () => {
    answerQuery(api.style.carousels.forItem, CAROUSEL);
    let progress: unknown;
    answerQuery(api.style.carousels.progress, () => progress);
    mutationOf(api.style.carousels.redraw).mockResolvedValue("job2");
    const { rerender } = renderInApp(<CarouselView itemId={ITEM} organizationId="team_1" />);
    fireEvent.click(screen.getByRole("button", { name: "Edit Slides" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Slides" });
    const words = within(dialog).getByLabelText("Slides") as HTMLTextAreaElement;
    expect(words.value).toBe(CAROUSEL.text);
    expect(within(dialog).getByText(/3 slides\./)).toBeInTheDocument();

    // A list with no points cannot be drawn: it says why and waits.
    fireEvent.change(words, { target: { value: "List: Nothing" } });
    expect(within(dialog).getByText(/Slide 1 is a list with no points/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Draw Again" })).toBeDisabled();

    fireEvent.change(words, { target: { value: "Hook: Charge more\n\nCTA: Follow" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: /Magazine/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Draw Again" }));
    await waitFor(() =>
      expect(mutationOf(api.style.carousels.redraw)).toHaveBeenCalledWith({
        itemId: ITEM,
        slides: "Hook: Charge more\n\nCTA: Follow",
        layout: "magazine",
        size: "4:5",
      }),
    );
    progress = { status: "drawing" };
    rerender(<CarouselView itemId={ITEM} organizationId="team_1" />);
    expect(await within(dialog).findByRole("button", { name: /Drawing/ })).toBeDisabled();

    progress = { status: "done", itemId: "new1", shortIds: ["I9", "I10", "F3", "F4"] };
    rerender(<CarouselView itemId={ITEM} organizationId="team_1" />);
    await waitFor(() => expect(pushed).toHaveBeenCalledWith("/library/new1"));
    expect(toastSuccess).toHaveBeenCalledWith("Drawn again as I9.");
  });

  test("says why when drawing again failed, and lets it be tried again", async () => {
    answerQuery(api.style.carousels.forItem, { ...CAROUSEL, size: "1:1" });
    answerQuery(api.style.carousels.progress, {
      status: "failed",
      error: "The toolkit could not draw slide 2.",
    });
    mutationOf(api.style.carousels.redraw).mockResolvedValue("job2");
    renderInApp(<CarouselView itemId={ITEM} organizationId="team_1" />);
    expect((await screen.findAllByTestId("carousel-slide"))[0]).toHaveClass("aspect-square");
    fireEvent.click(screen.getByRole("button", { name: "Edit Slides" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Draw Again" }));
    expect(
      await within(dialog).findByText("The toolkit could not draw slide 2."),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Draw Again" })).toBeEnabled();
  });

  test("has no Edit Slides when what it was drawn with is gone, and nothing for other files", () => {
    answerQuery(api.style.carousels.forItem, { ...CAROUSEL, text: null });
    const { unmount } = renderInApp(<CarouselView itemId={ITEM} organizationId="team_1" />);
    expect(screen.queryByRole("button", { name: "Edit Slides" })).toBeNull();
    unmount();
    answerQuery(api.style.carousels.forItem, null);
    const { container } = renderInApp(<CarouselView itemId={ITEM} organizationId="team_1" />);
    expect(container).toBeEmptyDOMElement();
  });
});
