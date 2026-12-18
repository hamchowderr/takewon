import { api } from "@convex/_generated/api";
import { screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { answerQuery, replaced } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { HOSTED_LANDING, SelfHostedOnly } from "./self-hosted-only";
import { settingsGroupsFor } from "./settings-pages";

function slugs(hosted: boolean) {
  return settingsGroupsFor(hosted).flatMap((group) => group.pages.map((page) => page.slug));
}

describe("settings only a self-hosted copy has", () => {
  test("the hosted menu leaves out Toolkit and Plan & Usage", () => {
    expect(slugs(true)).not.toContain("toolkit");
    expect(slugs(true)).not.toContain("plan");
    expect(slugs(true)).toContain("agent");
    expect(settingsGroupsFor(true).map((group) => group.label)).not.toContain("This Copy");
  });

  test("a self-hosted menu keeps them", () => {
    expect(slugs(false)).toContain("toolkit");
    expect(slugs(false)).toContain("plan");
  });

  test("on hosted, the page is not shown and the address moves on to the account", () => {
    answerQuery(api.team.settings.get, { edition: "hosted" });
    renderInApp(
      <SelfHostedOnly>
        <p>Server address</p>
      </SelfHostedOnly>,
    );
    expect(screen.queryByText("Server address")).toBeNull();
    expect(replaced).toHaveBeenCalledWith(HOSTED_LANDING);
  });

  test("on a self-hosted copy, the page shows", () => {
    answerQuery(api.team.settings.get, { edition: "self-hosted" });
    renderInApp(
      <SelfHostedOnly>
        <p>Server address</p>
      </SelfHostedOnly>,
    );
    expect(screen.getByText("Server address")).toBeInTheDocument();
    expect(replaced).not.toHaveBeenCalled();
  });
});
