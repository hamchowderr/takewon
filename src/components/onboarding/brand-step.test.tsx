import { api } from "@convex/_generated/api";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { answerQuery, mutationOf } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { BrandStep } from "./brand-step";

const own = {
  logos: { mark: "https://example.com/icon.png" },
  colors: { accent: "#FACC15" },
  fonts: { heading: "Archivo" },
};

describe("the brand step of setting up", () => {
  test("saves the logo and main colour into the team's kit, keeping the rest of it", async () => {
    answerQuery(api.style.brandKits.get, { own, canEdit: true });
    const done = vi.fn();
    renderInApp(<BrandStep organizationId={TEAM.id} onDone={done} />);
    await userEvent.type(screen.getByLabelText("Main colour"), "#1D4ED8");
    await userEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(mutationOf(api.style.brandKits.save)).toHaveBeenCalledWith({
      organizationId: TEAM.id,
      kit: {
        logos: { mark: "https://example.com/icon.png" },
        colors: { accent: "#FACC15", primary: "#1D4ED8" },
        fonts: { heading: "Archivo" },
      },
    });
    expect(done).toHaveBeenCalled();
  });

  test("goes on without saving when nothing was typed", async () => {
    answerQuery(api.style.brandKits.get, { own: {}, canEdit: true });
    const done = vi.fn();
    renderInApp(<BrandStep organizationId={TEAM.id} onDone={done} />);
    await userEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(mutationOf(api.style.brandKits.save)).not.toHaveBeenCalled();
    expect(done).toHaveBeenCalled();
  });
});
