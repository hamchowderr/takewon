import { api } from "@convex/_generated/api";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";

import { actionOf, toastError, toastSuccess } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { ChatGptPlanCard } from "./chatgpt-plan-card";

const PLAN = {
  email: "jordan@example.com",
  setAt: Date.UTC(2026, 10, 29, 12),
  models: [
    { slug: "gpt-6.2-sol", name: "GPT-6.2" },
    { slug: "gpt-6.1-sol", name: "GPT-6.1" },
  ],
};
const BACK = "http://127.0.0.1:1477/auth/callback?code=abc&state=xyz&client_id=oaiapp_1";

afterEach(() => vi.unstubAllGlobals());

/** A tab opened by the card, standing in for the browser's. */
function stubTabs() {
  const tab = { location: { href: "" }, close: vi.fn() };
  const open = vi.fn(() => tab);
  vi.stubGlobal("open", open);
  return { tab, open };
}

describe("signing in with ChatGPT (self-hosted)", () => {
  test("Continue with ChatGPT opens OpenAI's sign-in, then the pasted address finishes it", async () => {
    const user = userEvent.setup();
    const { tab } = stubTabs();
    actionOf(api.integrations.chatgptPlan.start).mockResolvedValueOnce({
      url: "https://auth.openai.com/api/accounts/authorize?client_id=dynamic_agent_client",
      redirectUri: "http://127.0.0.1:1477/auth/callback",
    });
    const { rerender } = renderInApp(<ChatGptPlanCard plan={null} canEdit />);
    expect(screen.queryByLabelText("Then Paste the Address")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Continue with ChatGPT/ }));
    expect(actionOf(api.integrations.chatgptPlan.start)).toHaveBeenCalledWith({
      organizationId: "team_1",
    });
    await waitFor(() =>
      expect(tab.location.href).toBe(
        "https://auth.openai.com/api/accounts/authorize?client_id=dynamic_agent_client",
      ),
    );

    const field = await screen.findByLabelText("Then Paste the Address");
    await user.type(field, BACK);
    await user.click(screen.getByRole("button", { name: "Finish" }));
    expect(actionOf(api.integrations.chatgptPlan.finish)).toHaveBeenCalledWith({
      organizationId: "team_1",
      address: BACK,
    });

    // Once signed in: who, the plan's models, and OpenAI's one-time note.
    rerender(<ChatGptPlanCard plan={PLAN} canEdit />);
    expect(await screen.findByText("You're using your ChatGPT plan")).toBeInTheDocument();
    expect(screen.getByText("Signed in as jordan@example.com")).toBeInTheDocument();
    expect(screen.getByText("GPT-6.2, GPT-6.1")).toBeInTheDocument();
    for (const link of screen.getAllByRole("link", { name: "Manage usage" })) {
      expect(link).toHaveAttribute("href", "https://chatgpt.com/settings/usage");
    }
    await user.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByText("You're using your ChatGPT plan")).not.toBeInTheDocument();
  });

  test("says why a pasted address was refused and keeps it to fix", async () => {
    const user = userEvent.setup();
    stubTabs();
    actionOf(api.integrations.chatgptPlan.start).mockResolvedValueOnce({
      url: "https://auth.test",
      redirectUri: "",
    });
    actionOf(api.integrations.chatgptPlan.finish).mockRejectedValueOnce(new Error("not it"));
    renderInApp(<ChatGptPlanCard plan={null} canEdit />);
    await user.click(screen.getByRole("button", { name: /Continue with ChatGPT/ }));
    await user.type(await screen.findByLabelText("Then Paste the Address"), "https://example.com");
    await user.click(screen.getByRole("button", { name: "Finish" }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(screen.getByLabelText("Then Paste the Address")).toHaveValue("https://example.com");
  });

  test("an owner signs out; members only see who is signed in", async () => {
    const user = userEvent.setup();
    const { unmount } = renderInApp(<ChatGptPlanCard plan={PLAN} canEdit />);
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(actionOf(api.integrations.chatgptPlan.signOut)).toHaveBeenCalledWith({
      organizationId: "team_1",
    });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
    unmount();

    const member = renderInApp(<ChatGptPlanCard plan={PLAN} canEdit={false} />);
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
    member.unmount();
    renderInApp(<ChatGptPlanCard plan={null} canEdit={false} />);
    expect(screen.queryByRole("button", { name: /Continue with ChatGPT/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Only a team owner or admin/)).toBeInTheDocument();
  });
});
