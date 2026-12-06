import { api } from "@convex/_generated/api";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";

import { answerQuery } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { adminRouteFor } from "./admin-routes";
import { ToolkitServer } from "./toolkit-server";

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
  answerQuery(api.toolkitConnections.list, [ours]);
  answerQuery(api.toolkitConnections.offersOurs, true);
  answerQuery(api.teamSettings.get, {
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

describe("Platform Admin, Toolkit Server", () => {
  test("is an Admin page", () => {
    expect(adminRouteFor("/admin/toolkit")?.title).toBe("Toolkit Server");
  });

  test("the operator sees the lent toolkit and the Runs settings", () => {
    answerQuery(api.operator.me, true);
    renderInApp(<ToolkitServer />);
    expect(screen.getByRole("heading", { name: "Toolkit Server" })).toBeInTheDocument();
    expect(screen.getByText("Ours, run for you")).toBeInTheDocument();
    expect(screen.getByText("Jobs at once")).toBeInTheDocument();
  });

  test("nobody else sees it", () => {
    answerQuery(api.operator.me, false);
    renderInApp(<ToolkitServer />);
    expect(screen.queryByText("Ours, run for you")).toBeNull();
    expect(screen.getByText(/Only the people who run this copy/)).toBeInTheDocument();
  });
});
