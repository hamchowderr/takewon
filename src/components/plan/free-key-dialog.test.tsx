import { api } from "@convex/_generated/api";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";

import { actionOf, answerQuery, mutationOf, place, toastSuccess } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { FreeKeyOffer, FreeKeyUnlock } from "./free-key-dialog";

const OFFER = { email: "rosa.diaz@example.test", prompt: true, sentTo: null };

describe("the free-key window after setup", () => {
  test("offers the free features with the owner's email filled in", () => {
    answerQuery(api.licence.freeKey.offer, OFFER);
    renderInApp(<FreeKeyOffer />);
    expect(
      screen.getByRole("dialog", { name: "Get Extra Features for Free (Forever)" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Automation Folders")).toBeInTheDocument();
    expect(screen.getByText("Run History Search")).toBeInTheDocument();
    expect(screen.getByLabelText("Email to Send Your Licence Key To")).toHaveValue(
      "rosa.diaz@example.test",
    );
  });

  test("Send Me a Free Key asks for the key and says where it went", async () => {
    answerQuery(api.licence.freeKey.offer, OFFER);
    actionOf(api.licence.freeKey.send).mockResolvedValue({ sentTo: "rosa@saltwater.test" });
    const user = userEvent.setup();
    renderInApp(<FreeKeyOffer />);
    const email = screen.getByLabelText("Email to Send Your Licence Key To");
    await user.clear(email);
    await user.type(email, "rosa@saltwater.test");
    await user.click(screen.getByRole("button", { name: "Send Me a Free Key" }));
    expect(actionOf(api.licence.freeKey.send)).toHaveBeenCalledWith({
      email: "rosa@saltwater.test",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(toastSuccess).toHaveBeenCalledWith(
      "Your free licence key is on its way to rosa@saltwater.test. Open the email and press Activate Licence Key.",
    );
    expect(mutationOf(api.licence.freeKey.skip)).not.toHaveBeenCalled();
  });

  test("a refusal stays in the window in the service's own words", async () => {
    answerQuery(api.licence.freeKey.offer, OFFER);
    actionOf(api.licence.freeKey.send).mockRejectedValue(
      new ConvexError({ code: "free_key_refused", message: "Use an email address you keep." }),
    );
    const user = userEvent.setup();
    renderInApp(<FreeKeyOffer />);
    await user.click(screen.getByRole("button", { name: "Send Me a Free Key" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Use an email address you keep.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  test("Skip closes it and remembers", async () => {
    answerQuery(api.licence.freeKey.offer, OFFER);
    const user = userEvent.setup();
    renderInApp(<FreeKeyOffer />);
    await user.click(screen.getByRole("button", { name: "Skip" }));
    expect(mutationOf(api.licence.freeKey.skip)).toHaveBeenCalledWith({});
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("waits while the welcome tour is asked for, and stays shut once skipped or sent", () => {
    answerQuery(api.licence.freeKey.offer, OFFER);
    place.search = "?tour=start";
    const { unmount } = renderInApp(<FreeKeyOffer />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    unmount();
    place.search = "";
    answerQuery(api.licence.freeKey.offer, { ...OFFER, prompt: false });
    renderInApp(<FreeKeyOffer />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("never shows where there is no offer", () => {
    answerQuery(api.licence.freeKey.offer, null);
    renderInApp(<FreeKeyOffer />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("the Unlock line on Plan & Usage", () => {
  test("opens the window on request", async () => {
    answerQuery(api.licence.freeKey.offer, { ...OFFER, prompt: false });
    const user = userEvent.setup();
    renderInApp(<FreeKeyUnlock />);
    expect(screen.getByText("Selected features for free (forever).")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Get a Free Key" }));
    expect(
      screen.getByRole("dialog", { name: "Get Extra Features for Free (Forever)" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("after sending, says where the key went and offers to send it again", () => {
    answerQuery(api.licence.freeKey.offer, {
      ...OFFER,
      prompt: false,
      sentTo: "rosa@saltwater.test",
    });
    renderInApp(<FreeKeyUnlock />);
    expect(
      screen.getByText(
        "Your free key was sent to rosa@saltwater.test. Open the email and press Activate Licence Key.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send Again" })).toBeInTheDocument();
  });

  test("is not there for a copy with a key, a non-owner or hosted", () => {
    answerQuery(api.licence.freeKey.offer, null);
    renderInApp(<FreeKeyUnlock />);
    expect(screen.queryByText("Unlock")).not.toBeInTheDocument();
  });
});
