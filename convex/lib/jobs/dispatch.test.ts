import { ToolkitError } from "@takewon/step-catalog";
import { expect, test } from "vitest";
import { UploadLinkError } from "../uploads/links";
import { failureOf } from "./dispatch";

test("a toolkit that refuses fails for good; one that is busy may be back shortly", () => {
  expect(failureOf(new ToolkitError("no", 400, "bad input"))).toEqual({
    message: "The toolkit refused the job (HTTP 400). bad input",
    permanent: true,
    toolkitTrouble: false,
  });
  expect(failureOf(new ToolkitError("busy", 503, ""))).toEqual({
    message: "The toolkit was not ready for the job (HTTP 503). ",
    permanent: false,
    toolkitTrouble: true,
  });
});

test("a problem a person can fix keeps its words; anything else is the toolkit out of reach", () => {
  expect(failureOf(new UploadLinkError("That file is gone."))).toEqual({
    message: "That file is gone.",
    permanent: true,
    toolkitTrouble: false,
  });
  expect(failureOf(new Error("socket hang up"))).toEqual({
    message: "The toolkit could not be reached.",
    permanent: false,
    toolkitTrouble: true,
  });
});
