import { api } from "@convex/_generated/api";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { answerQuery } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { TeamApprovalSettings } from "./approval-panel.paid";

const members = [
  { userId: "olu", name: "Olu Bello", email: "olu@example.test", role: "owner" },
  { userId: "ana", name: "Ana Reyes", email: "ana@example.test", role: "member" },
];

function show(input: Record<string, unknown> = {}) {
  const onChange = vi.fn();
  renderInApp(
    <TeamApprovalSettings node={{ id: "approval", kind: "approval", input }} onChange={onChange} />,
  );
  return onChange;
}

describe("the Approval step's settings", () => {
  test("lists the active team and says anyone can approve when nobody is picked", () => {
    let asked: unknown;
    answerQuery(api.team.teams.members, (args: Record<string, unknown>) => {
      asked = args;
      return members;
    });
    show();
    expect(asked).toEqual({ organizationId: TEAM.id });
    expect(
      screen.getByText(/Nobody picked, so anyone on the team can approve/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Olu Bello/)).toBeInTheDocument();
    expect(screen.getByText("Owner")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Ana Reyes/ })).not.toBeChecked();
  });

  test("ticking a person names them as reviewer", () => {
    answerQuery(api.team.teams.members, members);
    const onChange = show();
    fireEvent.click(screen.getByRole("checkbox", { name: /Ana Reyes/ }));
    expect(onChange).toHaveBeenCalledWith({ input: { reviewers: ["ana"] } });
  });

  test("a named reviewer is described with owners and admins", () => {
    answerQuery(api.team.teams.members, members);
    show({ reviewers: ["ana"] });
    expect(screen.getByRole("checkbox", { name: /Ana Reyes/ })).toBeChecked();
    expect(
      screen.getByText(/Only Ana Reyes can approve, plus team owners and admins/),
    ).toBeInTheDocument();
  });

  test("names the chat apps approvals can be decided in", () => {
    answerQuery(api.team.teams.members, members);
    show();
    expect(
      screen.getByText(/approve or send it back in Slack, Discord, Microsoft Teams or Telegram/),
    ).toBeInTheDocument();
  });

  test("can let the client approve", () => {
    answerQuery(api.team.teams.members, members);
    const onChange = show();
    fireEvent.click(screen.getByRole("switch", { name: /The client approves/ }));
    expect(onChange).toHaveBeenCalledWith({ input: { client: true } });
  });

  test("a step the client approves shows it on, and switches off", () => {
    answerQuery(api.team.teams.members, members);
    const onChange = show({ client: true });
    const toggle = screen.getByRole("switch", { name: /The client approves/ });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith({ input: { client: undefined } });
  });

  test("can let the reviewer fix the words, and switch it off again", () => {
    answerQuery(api.team.teams.members, members);
    const onChange = show();
    fireEvent.click(screen.getByRole("switch", { name: /Let them fix the words/ }));
    expect(onChange).toHaveBeenCalledWith({ input: { fixWords: true } });
  });

  test("a step set to fix the words shows it on", () => {
    answerQuery(api.team.teams.members, members);
    const onChange = show({ fixWords: true });
    const toggle = screen.getByRole("switch", { name: /Let them fix the words/ });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith({ input: { fixWords: undefined } });
  });

  test("switching the time limit on starts at 24 hours, rejecting", () => {
    answerQuery(api.team.teams.members, members);
    const onChange = show();
    expect(screen.queryByLabelText("If nobody decides within")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: /Decide by itself/ }));
    expect(onChange).toHaveBeenCalledWith({
      input: { timeLimit: 24, timeLimitUnit: "hours", whenTimeUp: "reject" },
    });
  });

  test("a limit over 6 days is explained", () => {
    answerQuery(api.team.teams.members, members);
    show({ timeLimit: 8, timeLimitUnit: "days" });
    expect(screen.getByLabelText("If nobody decides within")).toHaveValue("8");
    expect(screen.getByText(/6 days at most/)).toBeInTheDocument();
  });

  test("shows the team loading", () => {
    answerQuery(api.team.teams.members, undefined);
    show();
    expect(screen.getByText("Loading the team…")).toBeInTheDocument();
  });
});
