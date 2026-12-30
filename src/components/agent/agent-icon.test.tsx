import { render, screen } from "@testing-library/react";
import { Bot } from "lucide-react";
import { describe, expect, test } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import { AGENT_PERSON, Face } from "@/components/review/person";

import { AgentTrigger } from "./agent-rail";
import { CATEGORY_ICONS } from "../automations/node-look";
import { nodeLook } from "../automations/node-look";

// The agent's mark is a robot everywhere it shows, never the sparkle star.
describe("the agent's robot icon", () => {
  test("the open button in the bar along the top is the robot, with no star", () => {
    const { container } = render(
      <TooltipProvider>
        <AgentTrigger />
      </TooltipProvider>,
    );
    expect(container.querySelector("svg[class*='sparkles']")).toBeNull();
    expect(container.querySelectorAll("svg")).toHaveLength(1);
    const open = screen.getByRole("button", { name: "Open the agent chat" });
    expect(open.querySelector("svg.lucide-bot")).not.toBeNull();
    expect(open.querySelector("svg[class*='panel-right']")).toBeNull();
  });

  test("the agent's face in the review room is the robot", () => {
    const { container } = render(<Face {...AGENT_PERSON} />);
    expect(container.querySelector("svg.lucide-bot")).not.toBeNull();
  });

  test("the Plan B-Roll step and the team's steps use the robot", () => {
    expect(nodeLook({ kind: "broll-plan", input: {} }).icon).toBe(Bot);
    expect(CATEGORY_ICONS.team).toBe(Bot);
  });
});
