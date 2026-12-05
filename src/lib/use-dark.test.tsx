import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";

import { useDark } from "./use-dark";

afterEach(() => document.documentElement.classList.remove("dark"));

test("follows the dark class on the page as it comes and goes", async () => {
  const { result } = renderHook(() => useDark());
  expect(result.current).toBe(false);
  await act(async () => document.documentElement.classList.add("dark"));
  expect(result.current).toBe(true);
  await act(async () => document.documentElement.classList.remove("dark"));
  expect(result.current).toBe(false);
});
