// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const config = JSON.parse(
  readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8"),
);
const hooks = readFileSync(new URL("../src-tauri/windows/hooks.nsh", import.meta.url), "utf8");

describe("the Windows installer", () => {
  test("names the company that signs the app as its publisher", () => {
    // Without this the uninstall entry shows "otakusolutions", taken from the identifier.
    expect(config.bundle.publisher).toBe("Otaku Financial Management LLC");
  });

  test("removes the program left behind by builds from before the rename", () => {
    expect(config.bundle.windows.nsis.installerHooks).toBe("./windows/hooks.nsh");
    for (const hook of ["NSIS_HOOK_POSTINSTALL", "NSIS_HOOK_POSTUNINSTALL"]) {
      const body = hooks.split(`!macro ${hook}`)[1]?.split("!macroend")[0] ?? "";
      expect(body).toContain('Delete "$INSTDIR\\ncat-dash-desktop.exe"');
    }
  });
});
