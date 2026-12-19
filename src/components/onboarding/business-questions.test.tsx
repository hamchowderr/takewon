import { api } from "@convex/_generated/api";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { answerQuery, mutationOf, toastError } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { BusinessQuestions } from "./business-questions";

const EMPTY = { answered: false, canEdit: true };

function renderQuestions(onDone = vi.fn()) {
  renderInApp(
    <BusinessQuestions organizationId={TEAM.id} stepsBefore={2} stepsTotal={10} onDone={onDone} />,
  );
  return onDone;
}

beforeEach(() => {
  answerQuery(api.team.business.get, EMPTY);
});

describe("asking about the business while setting up", () => {
  test("asks one question per screen, with an example, saving after each", async () => {
    const onDone = renderQuestions();
    expect(screen.getByText("Step 3 of 10")).toBeTruthy();
    expect(screen.getByText(/For example/)).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "What do you do?" }), {
      target: { value: "I'm Maya, a podcast host." },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Continue/ }));
    expect(await screen.findByRole("textbox", { name: "Who is it for?" })).toBeTruthy();
    expect(screen.getByText("Step 4 of 10")).toBeTruthy();
    expect(mutationOf(api.team.business.save)).toHaveBeenLastCalledWith({
      organizationId: TEAM.id,
      about: "I'm Maya, a podcast host.",
      audience: "",
      promise: "",
      links: "",
    });

    // Back keeps what was typed.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(
      (screen.getByRole("textbox", { name: "What do you do?" }) as HTMLTextAreaElement).value,
    ).toBe("I'm Maya, a podcast host.");
    fireEvent.click(screen.getByRole("button", { name: /^Continue/ }));
    await screen.findByRole("textbox", { name: "Who is it for?" });

    // An empty answer can be left for later.
    fireEvent.click(screen.getByRole("button", { name: "Continue without this" }));
    await screen.findByRole("textbox", { name: "What do you promise?" });
    fireEvent.click(screen.getByRole("button", { name: "Continue without this" }));
    fireEvent.change(await screen.findByRole("textbox", { name: "Where can people find you?" }), {
      target: { value: "https://maya.example" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Continue/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(mutationOf(api.team.business.save)).toHaveBeenLastCalledWith(
      expect.objectContaining({ links: "https://maya.example" }),
    );
  });

  test("starts from answers given before, and can be skipped", () => {
    answerQuery(api.team.business.get, { ...EMPTY, answered: true, about: "We make sermons." });
    const onDone = renderQuestions();
    expect(
      (screen.getByRole("textbox", { name: "What do you do?" }) as HTMLTextAreaElement).value,
    ).toBe("We make sermons.");
    fireEvent.click(screen.getByRole("button", { name: "Skip these questions" }));
    expect(onDone).toHaveBeenCalledOnce();
  });

  test("goes straight past for someone who cannot change the team's answers", async () => {
    answerQuery(api.team.business.get, { ...EMPTY, canEdit: false });
    const onDone = renderQuestions();
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  test("says so when an answer could not be saved", async () => {
    mutationOf(api.team.business.save).mockRejectedValue(new Error("boom"));
    renderQuestions();
    fireEvent.click(screen.getByRole("button", { name: "Continue without this" }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(screen.getByRole("textbox", { name: "What do you do?" })).toBeTruthy();
  });
});
