import { ArrowRight } from "lucide-react";

import { LICENSING_DOCS, SELF_HOSTING_DOCS } from "@/lib/docs-links";

import { linkClass } from "./help-parts";

/**
 * At the foot of Get Help: takewon also runs on your own computer, or on a server you own,
 * with the guide to do it and what the licence allows.
 */
export function RunItYourself() {
  return (
    <section aria-labelledby="run-it-yourself" className="grid max-w-2xl gap-2">
      <h2 id="run-it-yourself" className="text-lg font-semibold tracking-tight">
        Running takewon Yourself
      </h2>
      <p className="text-muted-foreground text-sm leading-relaxed text-pretty">
        Runs on your own computer, or on a server you own, with your own toolkit and storage if you
        like. takewon is source-available: you can read the code, change it and run it for your own
        business. Paid features need a licence key or a hosted plan.
      </p>
      <div className="flex flex-wrap gap-x-6 gap-y-1 pt-1 text-sm">
        <a href={SELF_HOSTING_DOCS} target="_blank" rel="noopener" className={linkClass}>
          Self-Hosting Guide
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </a>
        <a href={LICENSING_DOCS} target="_blank" rel="noopener" className={linkClass}>
          The Licence
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
