import type { Metadata } from "next";
import { Suspense } from "react";

import { JobsView } from "@/components/jobs/jobs-view";

export const metadata: Metadata = { title: "Jobs" };
export const instant = false;

export default function Page() {
  // Which jobs show (?show=all) is in the address, which is only known in the browser.
  return (
    <Suspense>
      <JobsView />
    </Suspense>
  );
}
