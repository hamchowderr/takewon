import { api } from "@convex/_generated/api";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { answerQuery, mutationOf } from "@/test/convex";

import { EmailPreferencesCard } from "./email-preferences-card";

const mine = (status: "none" | "pending" | "subscribed", since: number | null = null) => ({
  status,
  since,
  email: "maya@example.test",
  wording: "",
});

describe("Product news in Email Preferences", () => {
  test("starts unsubscribed, with a Subscribe button instead of a switch", async () => {
    answerQuery(api.team.news.mine, mine("none"));
    const subscribe = mutationOf(api.team.news.subscribeMine);
    subscribe.mockResolvedValue("sent");
    render(<EmailPreferencesCard />);
    expect(screen.getByText(/sent to maya@example.test/)).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.getByText("You're not subscribed.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Subscribe" }));
    await waitFor(() => expect(subscribe).toHaveBeenCalledWith({}));
  });

  test("while waiting for the link, says to check the inbox, and can resend or cancel", async () => {
    answerQuery(api.team.news.mine, mine("pending"));
    const subscribe = mutationOf(api.team.news.subscribeMine);
    subscribe.mockResolvedValue("sent");
    const unsubscribe = mutationOf(api.team.news.unsubscribeMine);
    render(<EmailPreferencesCard />);
    expect(screen.getByText("Check your inbox.")).toBeTruthy();
    expect(screen.getByText(/Open the link we sent to maya@example.test/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Subscribe" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Send the link again" }));
    await waitFor(() => expect(subscribe).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(unsubscribe).toHaveBeenCalledWith({}));
  });

  test("once confirmed, says since when, and Unsubscribe stops it", async () => {
    answerQuery(api.team.news.mine, mine("subscribed", Date.UTC(2026, 10, 20, 12)));
    const unsubscribe = mutationOf(api.team.news.unsubscribeMine);
    render(<EmailPreferencesCard />);
    expect(screen.getByText("Subscribed")).toBeTruthy();
    expect(screen.getByText(/since .*2026/)).toBeTruthy();
    expect(screen.getByText(/can't be switched off/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Unsubscribe" }));
    await waitFor(() => expect(unsubscribe).toHaveBeenCalledWith({}));
  });
});
