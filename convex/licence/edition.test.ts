import { afterEach, describe, expect, test } from "vitest";

import { isOurs } from "../integrations/toolkitConnections";
import { onOperatorToolkit, sameToolkit } from "../lib/edition";

afterEach(() => {
  delete process.env.TAKEWON_EDITION;
  delete process.env.HOSTED_TOOLKIT_URL;
});

// Whose toolkit a team is on decides whether its load is shown and whether the shared
// fair cap applies.
describe("whose toolkit it is", () => {
  test("the lent toolkit is ours, whatever path the team saved", () => {
    process.env.HOSTED_TOOLKIT_URL = "https://media.example/";
    expect(onOperatorToolkit("https://media.example")).toBe(true);
    expect(onOperatorToolkit("https://MEDIA.example/v1")).toBe(true);
  });

  // The platform owner's own team had saved the lent toolkit as http:// while the lent
  // address is https://, and Settings told him it was his own toolkit.
  test("the lent toolkit saved over http is still ours", () => {
    process.env.HOSTED_TOOLKIT_URL = "https://media.example";
    expect(onOperatorToolkit("http://media.example")).toBe(true);
    expect(isOurs("http://media.example")).toBe(true);
    expect(isOurs("https://media.example:443/")).toBe(true);
  });

  test("another server, or another port on it, is not ours", () => {
    process.env.HOSTED_TOOLKIT_URL = "https://media.example";
    expect(isOurs("https://media.other.example")).toBe(false);
    expect(isOurs("http://media.example:8080")).toBe(false);
    expect(sameToolkit("http://a.example:8080", "https://a.example:8080/x")).toBe(true);
  });

  test("a hosted team on its own toolkit looks after it itself", () => {
    process.env.TAKEWON_EDITION = "hosted";
    process.env.HOSTED_TOOLKIT_URL = "https://media.example";
    expect(onOperatorToolkit("https://toolkit.theirs.example")).toBe(false);
  });

  test("on the hosted edition with no lent address, every toolkit counts as ours", () => {
    process.env.TAKEWON_EDITION = "hosted";
    expect(onOperatorToolkit("https://toolkit.theirs.example")).toBe(true);
  });

  test("on a self-hosted copy that lends none, the team's toolkit is its own", () => {
    expect(onOperatorToolkit("https://toolkit.example")).toBe(false);
    expect(onOperatorToolkit(null)).toBe(false);
  });
});
