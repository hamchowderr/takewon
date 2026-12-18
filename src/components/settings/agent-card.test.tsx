import { api } from "@convex/_generated/api";
import { AGENT_MODELS, MAX_HOUSE_RULES_CHARS, NO_AGENT_SETTINGS } from "@takewon/automation-core";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { mutationOf, toastError, toastSuccess } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { AgentCard } from "./agent-card";

const models = AGENT_MODELS.map(({ id, name, note }) => ({ id, name, note }));

function show(agent = NO_AGENT_SETTINGS, canEdit = true) {
  return renderInApp(
    <AgentCard
      agent={agent}
      models={models}
      mostHouseRules={MAX_HOUSE_RULES_CHARS}
      canEdit={canEdit}
    />,
  );
}

describe("the agent card", () => {
  test("shows the server's model with nothing set, and nothing to save yet", () => {
    show();
    expect(screen.getByRole("combobox", { name: "Model" })).toHaveTextContent("Default");
    expect(screen.getByText("The model takewon uses unless you pick one.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    // Default platforms are in the Agent page's Knowledge.
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  test("saves the model, keeping the house rules and platforms it had", async () => {
    const user = userEvent.setup();
    show({ model: null, houseRules: "Never all capitals.", platforms: ["TikTok"] });
    await user.click(screen.getByRole("combobox", { name: "Model" }));
    await user.click(screen.getByRole("option", { name: "Claude Opus 5.5" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(mutationOf(api.team.teamSettings.setAgent)).toHaveBeenCalledWith({
      organizationId: "team_1",
      agent: {
        model: "anthropic/claude-opus-5-5",
        houseRules: "Never all capitals.",
        platforms: ["TikTok"],
      },
    });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Agent settings saved."));
  });

  test("shows the chosen model's note, and can undo changes", async () => {
    const user = userEvent.setup();
    show({ model: "anthropic/claude-opus-5-5", houseRules: "Be brief.", platforms: ["X"] });
    expect(screen.getByRole("combobox", { name: "Model" })).toHaveTextContent("Claude Opus 5.5");
    expect(screen.getByText(/most careful with long automations/)).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Model" }));
    await user.click(screen.getByRole("option", { name: "Default" }));
    await user.click(screen.getByRole("button", { name: "Undo changes" }));
    expect(screen.getByRole("combobox", { name: "Model" })).toHaveTextContent("Claude Opus 5.5");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  test("says why it could not save", async () => {
    const user = userEvent.setup();
    mutationOf(api.team.teamSettings.setAgent).mockRejectedValueOnce(new Error("offline"));
    show();
    await user.click(screen.getByRole("combobox", { name: "Model" }));
    await user.click(screen.getByRole("option", { name: "Claude Opus 5.5" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    // What they chose is kept, so they can try again.
    expect(screen.getByRole("combobox", { name: "Model" })).toHaveTextContent("Claude Opus 5.5");
  });

  test("is read-only for members who are not owners or admins", () => {
    show({ model: null, houseRules: "Be brief.", platforms: ["TikTok"] }, false);
    expect(screen.getByRole("combobox", { name: "Model" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    expect(screen.getByText("Only a team owner or admin can change this.")).toBeInTheDocument();
  });
});
