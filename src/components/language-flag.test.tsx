import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { LANGUAGES } from "@takewon/automation-core";
import { render } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { LanguageFlag } from "./language-flag";

/** The flag next to each language: one per language, from the flag set itself. */

const flagsDir = join(
  dirname(createRequire(import.meta.url).resolve("flag-icons/package.json")),
  "flags",
  "4x3",
);

describe("language flags", () => {
  test("every language's flag is one the flag set has", () => {
    const missing = LANGUAGES.filter(
      (language) => language.flag && !existsSync(join(flagsDir, `${language.flag}.svg`)),
    ).map((language) => `${language.code}: ${language.flag}`);
    expect(missing).toEqual([]);
  });

  test("a language variant shows its own country's flag", () => {
    const flagOf = (code: string) => LANGUAGES.find((language) => language.code === code)?.flag;
    expect(flagOf("en")).toBe("us");
    expect(flagOf("es")).toBe("es");
    expect(flagOf("es-419")).toBe("mx");
    expect(flagOf("pt")).toBe("pt");
    expect(flagOf("pt-BR")).toBe("br");
    expect(flagOf("fr-CA")).toBe("ca");
    expect(flagOf("ar")).toBe("arab");
    expect(flagOf("cy")).toBe("gb-wls");
  });

  test("shows the flag, hidden from screen readers", () => {
    const { container } = render(<LanguageFlag code="pt-BR" />);
    const flag = container.querySelector("[data-flag]");
    expect(flag?.getAttribute("data-flag")).toBe("br");
    expect(flag?.classList.contains("fi-br")).toBe(true);
    expect(flag?.getAttribute("aria-hidden")).toBe("true");
  });

  test("a language with no fitting flag shows a globe", () => {
    const { container } = render(<LanguageFlag code="eo" />);
    expect(container.querySelector("svg[data-flag='none']")).not.toBeNull();
    expect(container.querySelector(".fi")).toBeNull();
  });
});
