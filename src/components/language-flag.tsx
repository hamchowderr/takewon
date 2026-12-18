import "flag-icons/css/flag-icons.min.css";
import { languageOf } from "@takewon/automation-core";
import { Globe } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The flag shown next to a language's name in language lists (flag-icons, 4:3). It is a
 * scan aid only: the name beside it is the label, so the flag is hidden from screen
 * readers. A language with no fitting flag shows a globe.
 */
export function LanguageFlag({ code, className }: { code: string; className?: string }) {
  const flag = languageOf(code)?.flag ?? null;
  if (!flag) {
    return (
      <Globe
        aria-hidden="true"
        data-flag="none"
        className={cn("text-muted-foreground size-4 shrink-0", className)}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-flag={flag}
      className={cn(
        `fi fi-${flag}`,
        "shrink-0 rounded-[2px] shadow-[0_0_0_1px_rgb(0_0_0/0.08)]",
        className,
      )}
    />
  );
}
