"use client";

import { ExternalLink } from "lucide-react";

import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { LICENSING_DOCS, SELF_HOSTING_DOCS } from "@/lib/docs-links";

/**
 * At the foot of the team menu: what the Hosted or Self-hosted under the team's name means,
 * that takewon also runs on your own computer or a server you own, and the licence.
 */
export function EditionNote({ hosted }: { hosted: boolean }) {
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuGroup aria-label={hosted ? "Hosted" : "Self-hosted"}>
        <DropdownMenuLabel className="text-muted-foreground max-w-64 text-xs font-normal text-pretty">
          {hosted
            ? "Hosted: takewon runs this copy for you. It also runs on your own computer, or on a server you own."
            : "Self-hosted: this copy runs on a computer or a server your team looks after."}
        </DropdownMenuLabel>
        <DropdownMenuItem asChild>
          <a href={SELF_HOSTING_DOCS} target="_blank" rel="noopener">
            Running takewon Yourself
            <ExternalLink className="ml-auto" aria-hidden="true" />
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={LICENSING_DOCS} target="_blank" rel="noopener">
            The Licence
            <ExternalLink className="ml-auto" aria-hidden="true" />
          </a>
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </>
  );
}
