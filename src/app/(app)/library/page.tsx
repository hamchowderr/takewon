import type { Metadata } from "next";
import { Suspense } from "react";

import { LibraryView } from "@/components/library/library-view";

export const metadata: Metadata = { title: "Library" };
export const instant = false;

export default function Page() {
  // The open tab is in the address (?tab=), only known in the browser.
  return (
    <Suspense>
      <LibraryView />
    </Suspense>
  );
}
