import { api } from "@convex/_generated/api";
import { screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { answerQuery } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { adminRouteFor } from "./admin-routes";
import { AgentServer } from "./agent-server";

const answering = {
  address: "https://agent.example",
  status: "answering" as const,
  checkedAt: Date.UTC(2026, 11, 17, 18, 0),
  failures: 0,
  reason: null,
  lastAnsweredAt: Date.UTC(2026, 11, 17, 18, 0),
  downSince: null,
  alerted: false,
};

describe("Platform Admin, Agent Server", () => {
  test("is an Admin page", () => {
    expect(adminRouteFor("/admin/agent")?.title).toBe("Agent Server");
  });

  test("shows the agent answering at its address", () => {
    answerQuery(api.operator.me, true);
    answerQuery(api.agentHealth.read, answering);
    renderInApp(<AgentServer />);
    expect(screen.getByRole("heading", { name: "Agent Server" })).toBeInTheDocument();
    expect(screen.getByText("Answering")).toBeInTheDocument();
    expect(screen.getByText("https://agent.example")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("shows a dead address, why, and that the operator was emailed", () => {
    answerQuery(api.operator.me, true);
    answerQuery(api.agentHealth.read, {
      ...answering,
      address: "https://old-agent.example",
      status: "unreachable",
      failures: 2,
      reason: "Could not connect: fetch failed",
      downSince: Date.UTC(2026, 11, 17, 17, 50),
      alerted: true,
    });
    renderInApp(<AgentServer />);
    expect(screen.getByText("Can't Be Reached")).toBeInTheDocument();
    expect(screen.getByText("https://old-agent.example")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Could not connect: fetch failed");
    expect(screen.getByText("Failed Checks In A Row")).toBeInTheDocument();
    expect(screen.getByText(/You were emailed/)).toBeInTheDocument();
  });

  test("nobody else sees it", () => {
    answerQuery(api.operator.me, false);
    renderInApp(<AgentServer />);
    expect(screen.queryByText("Agent Server")).toBeNull();
    expect(screen.getByText(/Only the people who run this copy/)).toBeInTheDocument();
  });
});
