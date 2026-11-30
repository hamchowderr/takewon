import type { Metadata } from "next";
import { Suspense } from "react";

import { EffectsView } from "@/components/effects/effects-view";

export const metadata: Metadata = { title: "Effects" };
export const instant = false;

export default function Page() {
  // The open tab is in the address (?tab=), only known in the browser.
  return (
    <Suspense>
      <EffectsView />
    </Suspense>
  );
}
