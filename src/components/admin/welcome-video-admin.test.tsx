import { api } from "@convex/_generated/api";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { answerQuery, mutationOf, toastSuccess } from "@/test/convex";
import { renderInApp } from "@/test/render";

import { adminRouteFor } from "./admin-routes";
import { WelcomeVideoAdmin } from "./welcome-video-admin";

describe("Platform Admin, Welcome Video", () => {
  test("is an Admin page", () => {
    expect(adminRouteFor("/admin/welcome-video")?.title).toBe("Welcome Video");
  });

  test("the operator sets a link in place of the placeholder", async () => {
    answerQuery(api.team.operator.me, true);
    answerQuery(api.library.welcomeVideo.get, {
      url: "/welcome/placeholder.mp4",
      placeholder: true,
    });
    answerQuery(api.library.welcomeVideo.forOperator, { url: null, setAt: null });
    const save = mutationOf(api.library.welcomeVideo.set);
    renderInApp(<WelcomeVideoAdmin />);

    expect(screen.getByRole("heading", { name: "Now playing: the placeholder" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Use the Placeholder" })).toBeNull();
    const saveButton = screen.getByRole("button", { name: "Save" });
    expect(saveButton).toBeDisabled();
    await userEvent.type(
      screen.getByLabelText("Link to your video file"),
      "https://files.example/hello.mp4",
    );
    await userEvent.click(saveButton);
    expect(save).toHaveBeenCalledWith({ url: "https://files.example/hello.mp4" });
    expect(toastSuccess).toHaveBeenCalledWith("Saved. New teams see this video from now on.");
  });

  test("with a video set, the operator can go back to the placeholder", async () => {
    answerQuery(api.team.operator.me, true);
    answerQuery(api.library.welcomeVideo.get, {
      url: "https://files.example/hello.mp4",
      placeholder: false,
    });
    answerQuery(api.library.welcomeVideo.forOperator, {
      url: "https://files.example/hello.mp4",
      setAt: 1,
    });
    const save = mutationOf(api.library.welcomeVideo.set);
    renderInApp(<WelcomeVideoAdmin />);

    expect(screen.getByLabelText("Link to your video file")).toHaveValue(
      "https://files.example/hello.mp4",
    );
    await userEvent.click(screen.getByRole("button", { name: "Use the Placeholder" }));
    expect(save).toHaveBeenCalledWith({});
  });

  test("is hidden from anyone but the operator", () => {
    answerQuery(api.team.operator.me, false);
    answerQuery(api.library.welcomeVideo.get, {
      url: "/welcome/placeholder.mp4",
      placeholder: true,
    });
    answerQuery(api.library.welcomeVideo.forOperator, null);
    renderInApp(<WelcomeVideoAdmin />);
    expect(screen.queryByRole("heading", { name: "Welcome Video" })).toBeNull();
  });
});
