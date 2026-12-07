import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, test } from "vitest";

import {
  ACCENTS,
  APPEARANCE_CHOICES,
  type AppearanceSetting,
  applyAppearance,
  DEFAULT_APPEARANCE,
  LOOK_HEAD_SCRIPT,
  RADIUS_OPTIONS,
  LOOK_STORAGE_KEY,
  randomAppearance,
  rememberAppearance,
  rememberedAppearance,
} from "./appearance";

/** A person's look goes on <html> as attributes, and is kept for the next page load. */
const html = document.documentElement;
const look = { ...DEFAULT_APPEARANCE, color: "indigo", radius: "xl", mode: "dark" } as const;

afterEach(() => {
  for (const name of html.getAttributeNames()) {
    if (name.startsWith("data-look-")) html.removeAttribute(name);
  }
  html.classList.remove("dark");
  localStorage.clear();
});

describe("putting a look on the page", () => {
  test("only settings changed from the app's own look get an attribute; dark is the class", () => {
    applyAppearance(look);
    expect(html.getAttribute("data-look-color")).toBe("indigo");
    expect(html.getAttribute("data-look-radius")).toBe("xl");
    expect(html.hasAttribute("data-look-font")).toBe(false);
    expect(html.classList.contains("dark")).toBe(true);
    applyAppearance(DEFAULT_APPEARANCE);
    expect(html.hasAttribute("data-look-color")).toBe(false);
    expect(html.classList.contains("dark")).toBe(false);
  });

  test("in dark, the browser's own controls and the phone's bars turn dark too", () => {
    const tags = [0, 1].map(() => {
      const meta = document.createElement("meta");
      meta.name = "theme-color";
      meta.content = "#ffffff";
      document.head.append(meta);
      return meta;
    });
    applyAppearance({ ...DEFAULT_APPEARANCE, mode: "dark" });
    expect(html.style.colorScheme).toBe("dark");
    expect(tags.map((meta) => meta.content)).toEqual(["#0a0a0a", "#0a0a0a"]);
    applyAppearance(DEFAULT_APPEARANCE);
    expect(html.style.colorScheme).toBe("light");
    expect(tags.map((meta) => meta.content)).toEqual(["#ffffff", "#ffffff"]);
    for (const meta of tags) meta.remove();
  });

  test("a changed look is kept in this browser; the app's own look is forgotten", () => {
    rememberAppearance(look);
    expect(rememberedAppearance().color).toBe("indigo");
    rememberAppearance(DEFAULT_APPEARANCE);
    expect(localStorage.getItem(LOOK_STORAGE_KEY)).toBeNull();
    expect(rememberedAppearance()).toEqual(DEFAULT_APPEARANCE);
  });

  test("a random look only ever picks real choices", () => {
    const first = randomAppearance(() => 0);
    expect(first).toEqual(DEFAULT_APPEARANCE);
    const last = randomAppearance((count) => count - 1);
    expect(last.color).toBe("rose");
    expect(last.mode).toBe("dark");
  });
});

describe("the script in the page's head", () => {
  const run = () => new Function(LOOK_HEAD_SCRIPT)();

  test("puts the kept look on before anything is drawn", () => {
    rememberAppearance(look);
    run();
    expect(html.getAttribute("data-look-color")).toBe("indigo");
    expect(html.getAttribute("data-look-radius")).toBe("xl");
    expect(html.classList.contains("dark")).toBe(true);
  });

  test("ignores anything kept that is not on the lists, and broken storage", () => {
    localStorage.setItem(LOOK_STORAGE_KEY, JSON.stringify({ color: '"><script>', font: "x" }));
    run();
    expect(html.hasAttribute("data-look-color")).toBe(false);
    localStorage.setItem(LOOK_STORAGE_KEY, "{not json");
    expect(run).not.toThrow();
  });
});

describe("the styles", () => {
  const css = readFileSync(path.resolve(__dirname, "../app/appearance.css"), "utf8");
  const settingsInCss = (Object.keys(APPEARANCE_CHOICES) as AppearanceSetting[]).filter(
    // The sidebar and how it folds are props on the sidebar; dark is globals.css's .dark.
    (setting) => !["sidebar", "fold", "mode"].includes(setting),
  );

  test("every choice other than the app's own look has a rule", () => {
    for (const setting of settingsInCss) {
      for (const value of APPEARANCE_CHOICES[setting]) {
        if (value === DEFAULT_APPEARANCE[setting]) continue;
        expect(css, `${setting} ${value}`).toContain(`[data-look-${setting}="${value}"]`);
      }
    }
  });

  test("each corner choice previews the radius its rule sets", () => {
    for (const option of RADIUS_OPTIONS) {
      if (option.value === "default") continue;
      const rule = css.match(
        new RegExp(`\\[data-look-radius="${option.value}"\\]\\s*\\{\\s*--radius:\\s*([^;]+);`),
      );
      expect(rule?.[1], option.value).toBe(option.corner);
    }
  });

  test("each theme color draws with the numbers its swatch shows", () => {
    for (const [name, [l, c, h, text]] of Object.entries(ACCENTS)) {
      const rule = css.match(new RegExp(`\\[data-look-color="${name}"\\]\\s*\\{([^}]*)\\}`))?.[1];
      expect(rule, name).toBeDefined();
      expect(rule).toContain(`--look-l: ${l};`);
      expect(rule).toContain(`--look-c: ${c};`);
      expect(rule).toContain(`--look-h: ${h};`);
      expect(rule?.includes("--primary-foreground"), name).toBe(text === "dark");
    }
  });

  test("text on every theme color passes 4.5:1", () => {
    for (const [name, [l, c, h, text]] of Object.entries(ACCENTS)) {
      const on = text === "dark" ? oklchToRgb(0.15, 0.03, h) : oklchToRgb(1, 0, 0);
      expect(contrast(oklchToRgb(l, c, h), on), name).toBeGreaterThanOrEqual(4.5);
    }
  });
  // The tints a theme color puts on the quiet tones (appearance.css), as oklab mixes.
  const LIGHT = { background: [1, 0, 0], sidebar: [0.985, 0, 0], foreground: [0.145, 0, 0] };
  const DARK = { background: [0.145, 0, 0], sidebar: [0.205, 0, 0], foreground: [0.985, 0, 0] };
  const tints = [
    ["light", LIGHT, 0, { selected: 0.16, sidebar: 0.22, accent: 0.1 }],
    ["dark", DARK, 0.12, { selected: 0.22, sidebar: 0.24, accent: 0.14 }],
  ] as const;

  test("the rules put the color on the tones these checks use", () => {
    for (const token of ["--selected", "--sidebar-accent", "--accent", "--picked"]) {
      expect(css, token).toMatch(new RegExp(`html\\[data-look-color\\] \\{[^}]*${token}:`));
    }
    expect(css).toContain("--selected: color-mix(in oklab, var(--primary) 16%");
    expect(css).toContain("--sidebar-accent: color-mix(in oklab, var(--primary) 22%");
    expect(css).toContain("--selected: color-mix(in oklab, var(--primary) 22%");
    expect(css).toContain("--sidebar-accent: color-mix(in oklab, var(--primary) 24%");
    expect(css).toContain("--primary: oklch(calc(var(--look-l) + 0.12)");
  });

  test("in dark, dark text on every lighter theme color passes 4.5:1", () => {
    for (const [name, [l, c, h]] of Object.entries(ACCENTS)) {
      const on = oklchToRgb(0.15, 0.03, h);
      expect(contrast(oklchToRgb(l + 0.12, c, h), on), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  test("tinted text on every tinted tone passes 4.5:1, in light and dark", () => {
    for (const [mode, page, lift, share] of tints) {
      for (const [name, [l, c, h]] of Object.entries(ACCENTS)) {
        const primary = oklchToLab(l + lift, c, h);
        const text = mix(primary, page.foreground, 0.55);
        for (const [tone, base] of [
          ["selected", page.background],
          ["sidebar", page.sidebar],
          ["accent", page.background],
        ] as const) {
          const fill = mix(primary, base, share[tone]);
          expect(
            contrast(labToRgb(fill), labToRgb(text)),
            `${mode} ${name} ${tone}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  test("a picked tone is plainly different from the page around it", () => {
    for (const [mode, page, lift, share] of tints) {
      for (const [name, [l, c, h]] of Object.entries(ACCENTS)) {
        const fill = mix(oklchToLab(l + lift, c, h), page.sidebar, share.sidebar);
        expect(Math.hypot(fill[1], fill[2]), `${mode} ${name}`).toBeGreaterThan(0.025);
      }
    }
  });
});

function oklchToLab(l: number, c: number, h: number): number[] {
  return [l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];
}

/** color-mix(in oklab, one share%, two). */
function mix(one: number[], two: number[], share: number): number[] {
  return one.map((value, i) => value * share + two[i] * (1 - share));
}

function labToRgb([l, a, b]: number[]): number[] {
  const h = (Math.atan2(b, a) * 180) / Math.PI;
  return oklchToRgb(l, Math.hypot(a, b), h);
}

function oklchToRgb(l: number, c: number, h: number): number[] {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ].map((value) => Math.min(Math.max(value, 0), 1));
}

function contrast(one: number[], two: number[]): number {
  const luminance = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const [high, low] = [luminance(one), luminance(two)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}
