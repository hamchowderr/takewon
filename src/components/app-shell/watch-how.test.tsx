import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, test } from "vitest";

import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { answerQuery } from "@/test/convex";
import { api } from "@convex/_generated/api";

import { DashboardTour } from "./dashboard-tour";
import { WatchHowButton, WatchHowDialog } from "./watch-how";

function Page({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  return (
    <>
      <WatchHowButton pathname={pathname} open={open} onToggle={() => setOpen(!open)} />
      <WatchHowDialog
        pathname={pathname}
        open={open}
        playing={playing}
        onPlay={setPlaying}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

const video = () => document.querySelector<HTMLVideoElement>("video[slot=media]");

describe("Watch How", () => {
  test("is left out on a page no video explains", () => {
    render(<Page pathname="/toolkit" />);
    expect(screen.queryByRole("button", { name: "Watch How" })).toBeNull();
  });

  test("plays the page's first video in a dialog over the page, and closes", async () => {
    render(<Page pathname="/jobs" />);
    expect(video()).toBeNull();
    const button = screen.getByRole("button", { name: "Watch How" });
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    fireEvent.click(button);
    const dialog = screen.getByRole("dialog", { name: "Jobs" });
    // The player loads when a video is first opened, not with the page.
    await waitFor(() => expect(dialog.querySelector("media-controller")).toBeTruthy());
    expect(video()?.getAttribute("src")).toBe("https://takewon.com/watch/26-jobs.mp4");
    expect(video()?.hasAttribute("autoplay")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Close the video" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(video()).toBeNull();
  });

  test("Escape closes it and stops the video", () => {
    render(<Page pathname="/jobs" />);
    fireEvent.click(screen.getByRole("button", { name: "Watch How" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(video()).toBeNull();
  });

  test("switches to another of the page's videos", async () => {
    render(<Page pathname="/automations/abc/runs/xyz" />);
    fireEvent.click(screen.getByRole("button", { name: "Watch How" }));
    const list = screen.getByRole("navigation", { name: "Videos for this page" });
    const items = list.querySelectorAll("button");
    expect(items[0].getAttribute("aria-current")).toBe("true");
    fireEvent.click(items[1]);
    expect(screen.getByRole("dialog", { name: "A Backup Plan When A Step Fails" })).toBeTruthy();
    expect(items[1].getAttribute("aria-current")).toBe("true");
    await waitFor(() =>
      expect(video()?.getAttribute("src")).toBe(
        "https://takewon.com/watch/13-a-backup-plan-when-a-step-fails.mp4",
      ),
    );
  });

  test("a page with one video lists no others", () => {
    render(<Page pathname="/calendar" />);
    fireEvent.click(screen.getByRole("button", { name: "Watch How" }));
    expect(screen.getByRole("dialog", { name: "Your Calendar" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Videos for this page" })).toBeNull();
  });
});

describe("one place to learn a page", () => {
  function withTours(pathname: string) {
    answerQuery(api.team.tours.ended, true);
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    render(
      <TooltipProvider>
        <SidebarProvider>
          <DashboardTour>
            <WatchHowButton
              pathname={pathname}
              tourId="calendar"
              open={false}
              onToggle={() => {}}
            />
          </DashboardTour>
        </SidebarProvider>
      </TooltipProvider>,
    );
  }

  test("a page with a video and a tour has one button, opening both", async () => {
    withTours("/calendar");
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveTextContent("Watch How");
    fireEvent.pointerDown(buttons[0], { button: 0, ctrlKey: false });
    expect(await screen.findByRole("menuitem", { name: "Play The Video" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Take The Tour" })).toBeTruthy();
  });

  test("a page with only a tour shows Take The Tour alone", () => {
    withTours("/toolkit");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Take The Tour" })).toBeTruthy();
  });
});
