import { api } from "@convex/_generated/api";
import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { mutationOf, place } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { LinkedRoleStart } from "./linked-role-start";

// Discord's Linked Roles send people here: straight on to Discord's sign-in, then back
// with what Discord was told.

let assign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  assign = vi.fn();
  vi.stubGlobal("location", { ...window.location, assign });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("connecting takewon to a Discord role", () => {
  test("opens Discord's sign-in at once", async () => {
    const url = "https://discord.com/oauth2/authorize?scope=identify+role_connections.write";
    mutationOf(api.integrations.discordLinkedRole.start).mockResolvedValue(url);
    renderInApp(<LinkedRoleStart />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith(url));
  });

  test("a beta tester coming back is told the role is theirs, with nothing to retry", async () => {
    place.search = "?discord=beta";
    renderInApp(<LinkedRoleStart />);
    expect(await screen.findByRole("status")).toHaveTextContent(/Beta Tester role/);
    expect(mutationOf(api.integrations.discordLinkedRole.start)).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("someone outside the beta is told why, and can start again", async () => {
    place.search = "?discord=not_beta";
    renderInApp(<LinkedRoleStart />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/isn't in the beta/);
    expect(screen.getByRole("button", { name: "Start again" })).toBeInTheDocument();
  });

  test("shows what went wrong when the sign-in can't start", async () => {
    mutationOf(api.integrations.discordLinkedRole.start).mockRejectedValue(
      new Error("Discord is not set up"),
    );
    renderInApp(<LinkedRoleStart />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start again" })).toBeInTheDocument();
  });
});
