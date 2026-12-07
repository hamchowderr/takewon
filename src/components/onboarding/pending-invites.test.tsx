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
    render(<PendingInvites />);
    const list = await screen.findByRole("list", { name: "Teams you are invited to" });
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
    render(<PendingInvites />);
    fireEvent.click(await screen.findByRole("button", { name: "Join Northside Edit Co" }));
    expect(await screen.findByText("This invitation has expired.")).toBeTruthy();
    expect(replaced).not.toHaveBeenCalled();
    expect(auth.setActive).not.toHaveBeenCalled();
  });

  test("shows nothing when nobody has invited them", () => {
    answerQuery(api.paid.invitations.waitingForMe, []);
    const { container } = render(<PendingInvites />);
    expect(container.textContent).toBe("");
  });
});
