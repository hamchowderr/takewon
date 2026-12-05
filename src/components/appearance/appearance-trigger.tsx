"use client";

import { Palette } from "lucide-react";
import type { Ref } from "react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** The palette in the bar along the top: opens and closes the Appearance panel. */
export function AppearanceTrigger({
  open,
  onToggle,
  ref,
}: {
  open: boolean;
  onToggle: () => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          ref={ref}
          variant="ghost"
          size="icon-sm"
          aria-label="Appearance"
          aria-expanded={open}
          aria-controls="appearance-panel"
          data-state={open ? "on" : "off"}
          className="data-[state=on]:bg-accent"
          onClick={onToggle}
        >
          <Palette />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">Appearance</TooltipContent>
    </Tooltip>
  );
}
