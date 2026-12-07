import { api } from "@convex/_generated/api";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { answerQuery, replaced } from "@/test/convex";

import { PendingInvites } from "./pending-invites.paid";

/**
 * The first setup step lists the teams waiting for someone who was invited but signed up
 * without the invitation's link, so they join that team instead of making their own.
 */
const auth = vi.hoisted(() => ({
  acceptInvitation: vi.fn(),
  setActive: vi.fn(async () => ({ data: {} })),
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: { organization: auth },
}));

const invite = {
  id: "inv_1",
  organizationId: "team_9",
  organizationName: "Northside Edit Co",
  role: "member",
};

beforeEach(() => {
  auth.acceptInvitation.mockReset();
  auth.setActive.mockClear();
});

describe("teams you are invited to", () => {
  test("joining one accepts it, makes it the team in use and goes home", async () => {
    answerQuery(api.paid.invitations.waitingForMe, [invite]);
    auth.acceptInvitation.mockResolvedValue({ data: { invitation: invite } });
    render(<PendingInvites otherwise={<p>Name your team</p>} />);
    const list = await screen.findByRole("list", { name: "Teams you are invited to" });
    expect(screen.getByRole("heading", { name: "Join your team" })).toBeTruthy();
    // Invited, so not asked to make a team of their own.
    expect(screen.queryByText("Name your team")).toBeNull();
    expect(list.textContent).toContain("Northside Edit Co");
    expect(list.textContent).toContain("As a member");
    fireEvent.click(screen.getByRole("button", { name: "Join Northside Edit Co" }));
    await waitFor(() => expect(replaced).toHaveBeenCalledWith("/"));
    expect(auth.acceptInvitation).toHaveBeenCalledWith({ invitationId: "inv_1" });
    expect(auth.setActive).toHaveBeenCalledWith({ organizationId: "team_9" });
  });

  test("says why when the invitation can't be accepted, and stays", async () => {
    answerQuery(api.paid.invitations.waitingForMe, [invite]);
    auth.acceptInvitation.mockResolvedValue({ error: { message: "This invitation has expired." } });
    render(<PendingInvites otherwise={<p>Name your team</p>} />);
    fireEvent.click(await screen.findByRole("button", { name: "Join Northside Edit Co" }));
    expect(await screen.findByText("This invitation has expired.")).toBeTruthy();
    expect(replaced).not.toHaveBeenCalled();
    expect(auth.setActive).not.toHaveBeenCalled();
  });

  test("with no invitations, shows the usual team step", () => {
    answerQuery(api.paid.invitations.waitingForMe, []);
    render(<PendingInvites otherwise={<p>Name your team</p>} />);
    expect(screen.getByText("Name your team")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Teams you are invited to" })).toBeNull();
  });
});
