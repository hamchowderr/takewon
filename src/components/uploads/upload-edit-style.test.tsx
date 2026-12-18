import { api } from "@convex/_generated/api";
import { BUILTIN_ENTRIES } from "@takewon/style-library";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, test } from "vitest";

import { answerQuery } from "@/test/convex";
import { renderInApp, TEAM } from "@/test/render";

import { OnThisUpload } from "./on-this-upload";
import type { UploadStyle } from "./upload-edit-style";

const seen: { style: UploadStyle } = { style: null };
function Host() {
  const [style, setStyle] = useState<UploadStyle>(null);
  return (
    <OnThisUpload
      organizationId={TEAM.id}
      skipped={[]}
      onSkippedChange={() => {}}
      editStyle={style}
      onEditStyleChange={(next) => {
        seen.style = next;
        setStyle(next);
      }}
    />
  );
}

function library(teamDefault: string | null) {
  answerQuery(api.automations.automations.runOnUpload, []);
  answerQuery(api.style.styleLibrary.list, { entries: BUILTIN_ENTRIES, clients: {} });
  answerQuery(api.style.editStyleDefault.get, {
    style: teamDefault
      ? { id: "builtin:edit_style/keynote", name: teamDefault, strength: "normal" }
      : null,
    canEdit: true,
  });
}

describe("the edit style for an upload", () => {
  test("starts on the team's default, and a picked style takes a strength", async () => {
    const user = userEvent.setup();
    library("Keynote");
    renderInApp(<Host />);
    const picker = screen.getByRole("combobox", { name: "Edit style" });
    expect(picker).toHaveTextContent("Your team's default, Keynote");
    expect(screen.queryByRole("radio", { name: "Strong" })).toBeNull();

    await user.click(picker);
    await user.click(screen.getByRole("option", { name: "Rapid Fire" }));
    expect(seen.style).toEqual({ id: "builtin:edit_style/rapid-fire", strength: "normal" });
    await user.click(screen.getByRole("radio", { name: "Strong" }));
    expect(seen.style).toEqual({ id: "builtin:edit_style/rapid-fire", strength: "strong" });

    await user.click(screen.getByRole("combobox", { name: "Edit style" }));
    await user.click(screen.getByRole("option", { name: "Your team's default, Keynote" }));
    expect(seen.style).toBeNull();
  });

  test("says when the team has no default", () => {
    library(null);
    renderInApp(<Host />);
    expect(screen.getByText(/Your team has no default style\./)).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Edit style" })).toHaveTextContent(
      "Your team's default",
    );
  });
});
