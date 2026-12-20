import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

import { forgetLibraryLinks } from "@/components/library/library-media";

import { resetConvex } from "./convex";

afterEach(() => {
  cleanup();
  resetConvex();
  // Signed library links are kept for the whole tab; each test starts with none.
  forgetLibraryLinks();
  // A settings tab that a test opened is kept in the address (`?tab=…`); the next test
  // starts on the first tab again.
  if (typeof window !== "undefined" && window.location?.search?.includes("tab=")) {
    const url = new URL(window.location.href);
    url.searchParams.delete("tab");
    window.history.replaceState(null, "", url);
  }
});

// Tests that ask for the node environment have no page to prepare.
if (typeof Element !== "undefined") {
  // What jsdom leaves out and the screens use.
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = Observer as unknown as typeof ResizeObserver;
  // No media query matches unless a test says so (src/test/media.ts). The video player
  // (media-chrome) asks one as it loads.
  if (typeof window.matchMedia !== "function") {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  }
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};

  // A video that "plays": jsdom has the element but none of its behaviour.
  Object.defineProperty(HTMLMediaElement.prototype, "paused", {
    configurable: true,
    get() {
      return (this as { playing?: boolean }).playing !== true;
    },
  });
  HTMLMediaElement.prototype.play = function play() {
    (this as { playing?: boolean }).playing = true;
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  };
  HTMLMediaElement.prototype.pause = function pause() {
    (this as { playing?: boolean }).playing = false;
    this.dispatchEvent(new Event("pause"));
  };
  // A video's caption and sound tracks: jsdom gives plain lists, the player listens to them
  // for changes and reads them as lists.
  for (const kind of ["textTracks", "audioTracks"] as const) {
    Object.defineProperty(HTMLMediaElement.prototype, kind, {
      configurable: true,
      get() {
        const self = this as unknown as Record<string, EventTarget | undefined>;
        self[`_${kind}`] ??= Object.assign(new EventTarget(), {
          length: 0,
          [Symbol.iterator]: [][Symbol.iterator],
        });
        return self[`_${kind}`];
      },
    });
  }
}

vi.mock("convex/react", async () => (await import("./convex")).convexReact);
vi.mock("@convex-dev/presence/react", async () => (await import("./convex")).presenceReact);
vi.mock("next/navigation", async () => (await import("./convex")).nextNavigation);
vi.mock("sonner", async () => (await import("./convex")).sonner);
