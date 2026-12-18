import { api } from "@convex/_generated/api";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";

import { answerQuery } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { adminRouteFor } from "./admin-routes";
import { Servers } from "./servers";

const ours = {
  _id: "c1",
  ours: true,
  baseUrl: "https://media.example",
  apiKeyHint: "",
  status: "ok",
  buildNumber: "219",
  bucket: "takewon",
  lastCheckedAt: 1,
  lastError: null,
};

beforeEach(() => {
  answerQuery(api.agent.agentHealth.read, null);
  answerQuery(api.integrations.toolkitConnections.list, [ours]);
  answerQuery(api.integrations.toolkitConnections.offersOurs, true);
  answerQuery(api.team.teamSettings.get, {
    canEdit: true,
    maxParallelJobs: 2,
    mostAllowed: 20,
    stepRetries: 3,
    mostRetries: 10,
    aiLimit: null,
    aiLimitRange: { min: 0.05, max: 100 },
    clearInBetweenDays: null,
    clearInBetweenRange: { min: 1, max: 365, usual: 30 },
    brand: null,
    music: null,
  });
});

describe("Platform Admin, Servers", () => {
  test("is an Admin page", () => {
    expect(adminRouteFor("/admin/servers")?.title).toBe("Servers");
  });

  test("the operator sees the agent server and the lent toolkit on one page", () => {
    answerQuery(api.team.operator.me, true);
    renderInApp(<Servers />);
    expect(screen.getByRole("heading", { name: "Servers", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Agent Server", level: 2 })).toBeInTheDocument();
    expect(screen.getByText("Not Checked Yet")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Toolkit Server", level: 2 })).toBeInTheDocument();
    expect(screen.getByText("Ours, Run for You")).toBeInTheDocument();
    expect(screen.getByText("Jobs at Once")).toBeInTheDocument();
  });

  test("nobody else sees it", () => {
    answerQuery(api.team.operator.me, false);
    renderInApp(<Servers />);
    expect(screen.queryByText("Ours, Run for You")).toBeNull();
    expect(screen.queryByText("Agent Server")).toBeNull();
    expect(screen.getByText(/Only the people who run this copy/)).toBeInTheDocument();
  });
});
