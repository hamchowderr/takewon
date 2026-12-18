import { expect, test } from "vitest";
import { whoToForget } from "./events";

test("removing the app forgets the account for the account-wide app, the person otherwise", () => {
  const payload = { user_id: "u1", account_id: "a1" };
  expect(whoToForget({ payload }, true)).toEqual({ zoomUserId: "u1", zoomAccountId: "a1" });
  expect(whoToForget({ payload: { account_id: "a1" } }, true)).toEqual({
    zoomUserId: "",
    zoomAccountId: "a1",
  });
  expect(whoToForget({ payload: { user_id: "u1" } }, true)).toBeNull();
  expect(whoToForget({ payload }, false)).toEqual({ zoomUserId: "u1" });
  expect(whoToForget({}, false)).toBeNull();
});
