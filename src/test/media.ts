import { vi } from "vitest";

/**
 * Pretends the window is a given width for the screens' width queries (jsdom has no
 * matchMedia). `max-width` queries match when the window is at most that wide.
 */
export function windowWidth(px: number) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const rem = /max-width:\s*([\d.]+)rem/.exec(query);
    const limit = rem ? Number(rem[1]) * 16 : Infinity;
    return {
      matches: px <= limit,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
  });
}

/** Pretends the screen matches exactly the media queries that `matches` says yes to. */
export function mediaMatches(matches: (query: string) => boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: matches(query),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

/** A phone or tablet: worked with a finger, as wide as `px`. */
export function touchScreen(px = 390) {
  mediaMatches((query) => {
    if (query.includes("pointer: coarse")) return true;
    const rem = /max-width:\s*([\d.]+)rem/.exec(query);
    if (rem) return px <= Number(rem[1]) * 16;
    const pixels = /max-width:\s*([\d.]+)px/.exec(query);
    return pixels ? px <= Number(pixels[1]) : false;
  });
}
