import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { FolderDialog } from "./automation-folders";

vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));

function askToDelete(count: number) {
  render(
    <FolderDialog
      organizationId="team_1"
      dialog={{ mode: "delete", id: "f1" as never, name: "Shorts", count }}
      name=""
      onName={() => {}}
      onClose={() => {}}
    />,
  );
  return screen.getByRole("dialog");
}

describe("deleting a folder says what stays", () => {
  test.each([
    [0, "It is empty."],
    [1, "The automation in it stays, back on the main list."],
    [3, "The 3 automations in it stay, back on the main list."],
  ])("%i in it", (count, words) => {
    expect(askToDelete(count)).toHaveTextContent(words);
  });
});
