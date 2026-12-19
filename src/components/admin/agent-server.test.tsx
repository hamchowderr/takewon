import { api } from "@convex/_generated/api";
import { screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { answerQuery } from "@/test/convex";
import { renderInApp } from "@/test/render";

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

describe("Platform Admin, Servers: Agent Server", () => {
  test("shows the agent answering at its address", () => {
    answerQuery(api.agent.agentHealth.read, answering);
    renderInApp(<AgentServer />);
    expect(screen.getByRole("heading", { name: "Agent Server" })).toBeInTheDocument();
    expect(screen.getByText("Answering")).toBeInTheDocument();
    expect(screen.getByText("https://agent.example")).toBeInTheDocument();
  });

  test("shows a dead address as Can't Be Reached, without the raw error", () => {
    answerQuery(api.agent.agentHealth.read, {
      ...answering,
      address: "https://old-agent.example",
      status: "unreachable",
      failures: 2,
      reason: "Nothing answers at this address.",
      downSince: Date.UTC(2026, 11, 17, 17, 50),
      alerted: true,
    });
    renderInApp(<AgentServer />);
    expect(screen.getByText("Can't Be Reached")).toBeInTheDocument();
    expect(screen.getByText("https://old-agent.example")).toBeInTheDocument();
    expect(screen.queryByText("Nothing answers at this address.")).toBeNull();
    expect(screen.getByText("Failed Checks In A Row")).toBeInTheDocument();
  });
});
