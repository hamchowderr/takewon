import { describe, expect, test } from "vitest";
import { filesTabs } from "./files-tabs";

const ids = (tabs: { id: string }[]) => tabs.map((tab) => tab.id);

describe("the tabs of a Files app", () => {
  test("not connected and nothing brought in: only Connection", () => {
    expect(ids(filesTabs({ connected: false, history: false }))).toEqual(["connection"]);
  });

  test("not connected but files came in before: Connection first", () => {
    expect(ids(filesTabs({ connected: false, history: true }))).toEqual([
      "connection",
      "folders",
    ]);
  });

  test("connected: the page opens on Folders", () => {
    expect(ids(filesTabs({ connected: true, history: false }))).toEqual([
      "folders",
      "connection",
    ]);
  });

  test("connected but the sign-in needs doing again: Connection first", () => {
    expect(ids(filesTabs({ connected: true, needsSignIn: true, history: true }))).toEqual([
      "connection",
      "folders",
    ]);
  });
});
