// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import { Composer, MODELS } from "./composer";

afterEach(cleanup);

const renderComposer = (props: Partial<Parameters<typeof Composer>[0]> = {}) => {
  const onSend = props.onSend ?? vi.fn();
  render(<Composer onSend={onSend} globalDrop={false} speech={false} {...props} />, {
    wrapper: TooltipProvider,
  });
  return { onSend, box: screen.getByRole("textbox", { name: props.label ?? "Message" }) };
};

describe("the message box", () => {
  test("sends what was typed with the first model, then empties", async () => {
    const { onSend, box } = renderComposer();
    await userEvent.type(box, "Cut my podcast{Enter}");
    await waitFor(() =>
      expect(onSend).toHaveBeenCalledWith(
        expect.objectContaining({ text: "Cut my podcast", model: MODELS[0].id, webSearch: false }),
      ),
    );
    expect((box as HTMLTextAreaElement).value).toBe("");
  });

  test("keeps the words when the message was not sent", async () => {
    const { box } = renderComposer({ onSend: vi.fn().mockResolvedValue(false) });
    await userEvent.type(box, "Try again{Enter}");
    await waitFor(() => expect((box as HTMLTextAreaElement).value).toBe("Try again"));
  });

  test("sends nothing while empty", async () => {
    const { onSend, box } = renderComposer();
    await userEvent.type(box, "   {Enter}");
    expect(onSend).not.toHaveBeenCalled();
  });

  test("asks for a web search once it is switched on", async () => {
    const { onSend, box } = renderComposer();
    await userEvent.click(screen.getByRole("button", { name: /search/i }));
    await userEvent.type(box, "News today{Enter}");
    await waitFor(() =>
      expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ webSearch: true })),
    );
  });

  test("shows no model picker or search when the host turns them off", () => {
    renderComposer({ models: false, webSearch: false });
    expect(screen.queryByRole("button", { name: /search/i })).toBeNull();
    expect(screen.queryByText(MODELS[0].name)).toBeNull();
  });

  test("cannot be typed in while it is turned off", () => {
    const { box } = renderComposer({ disabled: true });
    expect(box.hasAttribute("disabled")).toBe(true);
  });
});
