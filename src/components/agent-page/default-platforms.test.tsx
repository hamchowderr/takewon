import { api } from "@convex/_generated/api";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { answerQuery, mutationOf, toastError } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { DefaultPlatforms } from "./default-platforms";

const agent = { model: null, houseRules: "Never all capitals.", platforms: ["X"] };

beforeEach(() => {
  answerQuery(api.team.teamSettings.get, { agent, canEdit: true });
});

describe("where clips go", () => {
  test("saves a tick at once, in the order the platforms are listed, keeping the rest", async () => {
    const user = userEvent.setup();
    renderInApp(<DefaultPlatforms />);
    expect(screen.getByRole("checkbox", { name: "X" })).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByRole("checkbox", { name: "TikTok" }));
    expect(mutationOf(api.team.teamSettings.setAgent)).toHaveBeenCalledWith({
      organizationId: "team_1",
      agent: { model: null, houseRules: "Never all capitals.", platforms: ["TikTok", "X"] },
    });
  });

  test("says when the ticks are kept", async () => {
    const user = userEvent.setup();
    renderInApp(<DefaultPlatforms />);
    expect(screen.getByRole("status")).toHaveTextContent("");
    await user.click(screen.getByRole("checkbox", { name: "TikTok" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved."));
  });

  test("says why a tick could not be saved", async () => {
    const user = userEvent.setup();
    mutationOf(api.team.teamSettings.setAgent).mockRejectedValueOnce(new Error("offline"));
    renderInApp(<DefaultPlatforms />);
    await user.click(screen.getByRole("checkbox", { name: "LinkedIn" }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(screen.getByRole("checkbox", { name: "LinkedIn" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  test("is read-only for members who are not owners or admins", () => {
    answerQuery(api.team.teamSettings.get, { agent, canEdit: false });
    renderInApp(<DefaultPlatforms />);
    expect(screen.getByRole("checkbox", { name: "TikTok" })).toBeDisabled();
    expect(screen.getByText(/Only a team owner or admin can change this/)).toBeInTheDocument();
  });
});
