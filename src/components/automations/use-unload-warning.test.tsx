import { renderHook } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { useUnloadWarning } from "./use-unload-warning";

function leave() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("the browser's warning on the way out", () => {
  test("is asked for only while changes are not saved yet", () => {
    const { rerender, unmount } = renderHook(({ unsaved }) => useUnloadWarning(unsaved), {
      initialProps: { unsaved: true },
    });
    expect(leave()).toBe(true);
    rerender({ unsaved: false });
    expect(leave()).toBe(false);
    rerender({ unsaved: true });
    unmount();
    expect(leave()).toBe(false);
  });
});
